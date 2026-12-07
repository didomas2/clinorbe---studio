import { isValidCivilDate } from '@/src/lib/date';
import type { Appointment, SurgicalCase, SurgicalOperativeRecord } from '@/src/types/models';

const ISO_DATE_TIME_REGEX = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Converte um instante local "YYYY-MM-DDTHH:mm" em minutos desde época UTC de referência
 * (aritmética civil exata, sem ambiguidade de fuso ou horário de verão).
 */
export function parseLocalDateTimeToMinutes(isoDateTime: string): number | null {
  if (typeof isoDateTime !== 'string') return null;
  const trimmed = isoDateTime.trim();
  const match = ISO_DATE_TIME_REGEX.exec(trimmed);
  if (!match) return null;

  const datePart = match[1];
  if (!isValidCivilDate(datePart)) return null;

  const [y, m, d] = datePart.split('-').map(Number);
  const hh = Number(match[2]);
  const mm = Number(match[3]);

  const utcMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  if (!Number.isFinite(utcMs)) return null;
  return Math.floor(utcMs / 60000);
}

export interface OperativeDurationCalculation {
  valid: boolean;
  durationMinutes?: number;
  crossesMidnight?: boolean;
  error?: string;
}

/**
 * Calcula a duração real da cirurgia em minutos usando data e hora completas
 * (YYYY-MM-DDTHH:mm), suportando cirurgias que atravessam a meia-noite.
 * Rejeita fim igual ou anterior ao início, datas inválidas ou durações improváveis (> 48h).
 */
export function calculateActualSurgeryDurationMinutes(
  startDateTimeIso: string,
  endDateTimeIso: string
): OperativeDurationCalculation {
  const startMin = parseLocalDateTimeToMinutes(startDateTimeIso);
  if (startMin === null) {
    return {
      valid: false,
      error: 'Data e horário de início inválidos. Utilize o formato completo de data e hora.',
    };
  }

  const endMin = parseLocalDateTimeToMinutes(endDateTimeIso);
  if (endMin === null) {
    return {
      valid: false,
      error: 'Data e horário de término inválidos. Utilize o formato completo de data e hora.',
    };
  }

  const diff = endMin - startMin;
  if (diff <= 0) {
    return {
      valid: false,
      error: 'O instante de término deve ser estritamente posterior ao instante de início.',
    };
  }

  if (diff > 48 * 60) {
    return {
      valid: false,
      error: 'A duração registrada excede 48 horas. Verifique as datas de início e término.',
    };
  }

  const crossesMidnight = startDateTimeIso.slice(0, 10) !== endDateTimeIso.slice(0, 10);

  return {
    valid: true,
    durationMinutes: diff,
    crossesMidnight,
  };
}

export function formatDurationMinutesLabel(minutes?: number | null): string {
  if (minutes === undefined || minutes === null || !Number.isFinite(minutes) || minutes < 0) {
    return 'Não informado';
  }
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  const rem = rounded % 60;
  if (hours === 0) return `${rem} min`;
  if (rem === 0) return `${hours}h`;
  return `${hours}h ${String(rem).padStart(2, '0')}min`;
}

export function calculateAppointmentDurationMinutes(appointment?: Appointment | null): number | null {
  if (!appointment) return null;
  const [sh, sm] = appointment.startTime.split(':').map(Number);
  const [eh, em] = appointment.endTime.split(':').map(Number);
  if (
    !Number.isFinite(sh) ||
    !Number.isFinite(sm) ||
    !Number.isFinite(eh) ||
    !Number.isFinite(em)
  ) {
    return null;
  }
  const diff = eh * 60 + em - (sh * 60 + sm);
  return diff > 0 ? diff : null;
}

export interface SurgeryDurationComparison {
  plannedMinutes: number;
  scheduledMinutes: number | null;
  actualMinutes: number | null;
  actualVsPlannedDeltaMinutes: number | null;
  actualVsScheduledDeltaMinutes: number | null;
}

/**
 * Diferencia explicitamente duração planejada, duração agendada e duração real registrada,
 * sem alterar registros históricos de agendamento.
 */
export function compareSurgeryDurations(params: {
  surgicalCase: SurgicalCase;
  linkedAppointment?: Appointment | null;
  operativeRecords: SurgicalOperativeRecord[];
}): SurgeryDurationComparison {
  const plannedMinutes = Math.max(0, Math.round(params.surgicalCase.plannedDurationMinutes));
  const scheduledMinutes = calculateAppointmentDurationMinutes(params.linkedAppointment);

  // Prioriza o registro transoperatório finalizado mais recente; se não houver, usa o rascunho mais recente
  const sorted = [...params.operativeRecords].sort((a, b) =>
    b.startDateTimeIso.localeCompare(a.startDateTimeIso)
  );
  const primaryRecord =
    sorted.find((r) => r.status === 'finalizado') ?? sorted[0] ?? null;

  const actualMinutes = primaryRecord ? primaryRecord.actualDurationMinutes : null;

  return {
    plannedMinutes,
    scheduledMinutes,
    actualMinutes,
    actualVsPlannedDeltaMinutes:
      actualMinutes !== null ? actualMinutes - plannedMinutes : null,
    actualVsScheduledDeltaMinutes:
      actualMinutes !== null && scheduledMinutes !== null
        ? actualMinutes - scheduledMinutes
        : null,
  };
}

export function validateOperativeRecordDraft(input: {
  startDateTimeIso: string;
  endDateTimeIso: string;
  proceduresPerformed: string;
  surgicalDescription: string;
  finalize?: boolean;
}): { valid: boolean; actualDurationMinutes?: number; error?: string } {
  const duration = calculateActualSurgeryDurationMinutes(
    input.startDateTimeIso,
    input.endDateTimeIso
  );
  if (!duration.valid || duration.durationMinutes === undefined) {
    return { valid: false, error: duration.error };
  }

  if (!input.proceduresPerformed.trim()) {
    return {
      valid: false,
      error: 'Informe ao menos os procedimentos realizados no registro cirúrgico.',
    };
  }

  if (input.finalize && input.surgicalDescription.trim().length < 10) {
    return {
      valid: false,
      error:
        'Para finalizar o registro cirúrgico demonstrativo, preencha a descrição cirúrgica completa.',
    };
  }

  return {
    valid: true,
    actualDurationMinutes: duration.durationMinutes,
  };
}

export function validateOperativeRecordAmendment(input: {
  reason: string;
  content: string;
}): { valid: boolean; error?: string } {
  if (!input.reason.trim() || input.reason.trim().length < 3) {
    return { valid: false, error: 'Informe o motivo da retificação vinculada.' };
  }
  if (!input.content.trim() || input.content.trim().length < 5) {
    return { valid: false, error: 'Informe o conteúdo da retificação vinculada.' };
  }
  return { valid: true };
}
