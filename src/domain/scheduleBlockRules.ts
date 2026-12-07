import { getWeekdayKeyFromIsoDate } from '@/src/domain/availabilityRules';
import {
  addDaysToIsoDate,
  isValidIsoDate,
  isValidTime24h,
  timeToMinutes,
} from '@/src/lib/date';
import { DEFAULT_LOCALE_CONFIG } from '@/src/lib/locale';
import {
  Appointment,
  EntityId,
  FlexibleBlockExceptionAuthorization,
  Patient,
  Professional,
  ScheduleBlock,
  ScheduleBlockConflictDetail,
  ScheduleBlockModality,
  ScheduleBlockRecurrence,
  ScheduleBlockType,
  WeekdayKey,
} from '@/src/types/models';

export interface ScheduleBlockInput {
  professionalId?: EntityId; // undefined => clinic-wide
  title: string;
  type: ScheduleBlockType;
  modality: ScheduleBlockModality;
  startDate: string;
  endDate: string;
  allDay: boolean;
  startTime?: string;
  endTime?: string;
  recurrence: ScheduleBlockRecurrence;
  recurrenceWeekdays?: WeekdayKey[];
  reason?: string;
}

export interface FlexibleBlockExceptionInput {
  confirmed: boolean;
  acknowledgedBlockIds: EntityId[];
  justification: string;
  authorizedByUserId: EntityId;
  authorizedByProfessionalId?: EntityId;
  authorizedByName?: string;
}

export const RESTRICTIVE_BLOCK_MESSAGE =
  'Horário indisponível devido a um bloqueio restritivo na agenda. Encaixe ou atendimento fora do expediente não sobrepõem bloqueios restritivos.';

export function validateScheduleBlockInput(
  input: ScheduleBlockInput
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.title.trim()) {
    errors.title = 'Informe um título para o bloqueio.';
  }
  if (!input.startDate || !isValidIsoDate(input.startDate)) {
    errors.startDate = 'Informe uma data inicial válida.';
  }
  if (!input.endDate || !isValidIsoDate(input.endDate)) {
    errors.endDate = 'Informe uma data final válida.';
  }
  if (
    input.startDate &&
    input.endDate &&
    isValidIsoDate(input.startDate) &&
    isValidIsoDate(input.endDate) &&
    input.endDate < input.startDate
  ) {
    errors.endDate = 'A data final não pode ser anterior à data inicial.';
  }

  if (!input.allDay) {
    const validStart = Boolean(input.startTime && isValidTime24h(input.startTime));
    const validEnd = Boolean(input.endTime && isValidTime24h(input.endTime));
    if (!validStart) {
      errors.startTime = 'Informe um horário inicial válido.';
    }
    if (!validEnd) {
      errors.endTime = 'Informe um horário final válido.';
    }
    if (validStart && validEnd && input.startTime && input.endTime) {
      if (timeToMinutes(input.endTime) <= timeToMinutes(input.startTime)) {
        errors.endTime = 'O horário final deve ser posterior ao inicial.';
      }
    }
  }

  if (
    input.recurrence === 'weekly' &&
    (!input.recurrenceWeekdays || input.recurrenceWeekdays.length === 0)
  ) {
    errors.recurrenceWeekdays = 'Selecione ao menos um dia da semana para a recorrência.';
  }

  return errors;
}

export function doesBlockApplyToDate(
  block: Pick<ScheduleBlock, 'startDate' | 'endDate' | 'recurrence' | 'recurrenceWeekdays'>,
  isoDate: string,
  timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone
): boolean {
  if (!isValidIsoDate(isoDate)) return false;
  if (isoDate < block.startDate || isoDate > block.endDate) return false;

  if (block.recurrence === 'weekly') {
    const weekday = getWeekdayKeyFromIsoDate(isoDate, timezone);
    const activeWeekdays =
      block.recurrenceWeekdays && block.recurrenceWeekdays.length > 0
        ? block.recurrenceWeekdays
        : [getWeekdayKeyFromIsoDate(block.startDate, timezone)];
    return activeWeekdays.includes(weekday);
  }

  return true;
}

export function getBlockDailyMinuteRange(
  block: Pick<ScheduleBlock, 'allDay' | 'startTime' | 'endTime'>
): { startMinutes: number; endMinutes: number; label: string } {
  if (block.allDay) {
    return { startMinutes: 0, endMinutes: 24 * 60, label: 'Dia inteiro' };
  }
  const s = timeToMinutes(block.startTime ?? '');
  const e = timeToMinutes(block.endTime ?? '');
  if (s < 0 || e <= s) {
    return { startMinutes: 0, endMinutes: 24 * 60, label: 'Dia inteiro' };
  }
  return {
    startMinutes: s,
    endMinutes: e,
    label: `${block.startTime}–${block.endTime}`,
  };
}

export function doesBlockApplyToProfessional(
  block: Pick<ScheduleBlock, 'organizationId' | 'professionalId'>,
  professionalId: EntityId,
  organizationId?: EntityId
): boolean {
  if (organizationId && block.organizationId !== organizationId) return false;
  return !block.professionalId || block.professionalId === professionalId;
}

export function findScheduleBlockConflicts(params: {
  organizationId?: EntityId;
  professionalId: EntityId;
  date: string;
  startTime: string;
  endTime: string;
  blocks: ScheduleBlock[];
  professionals?: Professional[];
  timezone?: string;
}): {
  blocks: ScheduleBlock[];
  details: ScheduleBlockConflictDetail[];
  restrictiveBlocks: ScheduleBlock[];
  flexibleBlocks: ScheduleBlock[];
  hasRestrictiveBlock: boolean;
} {
  const {
    organizationId,
    professionalId,
    date,
    startTime,
    endTime,
    blocks,
    professionals = [],
    timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone,
  } = params;

  const apptStart = timeToMinutes(startTime);
  const apptEnd = timeToMinutes(endTime);
  if (apptStart < 0 || apptEnd <= apptStart || !isValidIsoDate(date)) {
    return {
      blocks: [],
      details: [],
      restrictiveBlocks: [],
      flexibleBlocks: [],
      hasRestrictiveBlock: false,
    };
  }

  const matches = blocks.filter((block) => {
    if (!doesBlockApplyToProfessional(block, professionalId, organizationId)) return false;
    if (!doesBlockApplyToDate(block, date, timezone)) return false;
    const range = getBlockDailyMinuteRange(block);
    return apptStart < range.endMinutes && apptEnd > range.startMinutes;
  });

  const profMap = new Map(professionals.map((p) => [p.id, p]));
  const details: ScheduleBlockConflictDetail[] = matches.map((block) => {
    const range = getBlockDailyMinuteRange(block);
    const scopeLabel = block.professionalId
      ? profMap.get(block.professionalId)?.name ?? 'Profissional específico'
      : 'Toda a clínica';
    return {
      blockId: block.id,
      title: block.title,
      type: block.type,
      modality: block.modality,
      scopeLabel,
      date,
      timeRangeLabel: range.label,
      reason: block.reason,
    };
  });

  const restrictiveBlocks = matches.filter((b) => b.modality === 'restritivo');
  const flexibleBlocks = matches.filter((b) => b.modality === 'flexivel');

  return {
    blocks: matches,
    details,
    restrictiveBlocks,
    flexibleBlocks,
    hasRestrictiveBlock: restrictiveBlocks.length > 0,
  };
}

export function resolveFlexibleBlockException(params: {
  confirmation: FlexibleBlockExceptionInput;
  flexibleBlocks: ScheduleBlock[];
}): { errors: Record<string, string>; resolved?: FlexibleBlockExceptionAuthorization } {
  const { confirmation, flexibleBlocks } = params;
  const errors: Record<string, string> = {};

  const ackSet = new Set(confirmation.acknowledgedBlockIds ?? []);
  const allAcked = flexibleBlocks.every((b) => ackSet.has(b.id));
  if (!confirmation.confirmed || !allAcked) {
    errors.flexibleBlock =
      'Confirme a exceção para o bloqueio flexível identificado antes de salvar.';
  }
  if (!confirmation.justification?.trim()) {
    errors.flexibleBlockJustification =
      'Informe uma justificativa textual para agendar durante um bloqueio flexível.';
  }
  if (!confirmation.authorizedByUserId) {
    errors.flexibleBlockAuth = 'Identificação do responsável demonstrativo ausente.';
  }

  if (Object.keys(errors).length > 0) {
    return { errors };
  }

  return {
    errors,
    resolved: {
      authorized: true,
      blockIds: flexibleBlocks.map((b) => b.id),
      justification: confirmation.justification.trim(),
      authorizedByUserId: confirmation.authorizedByUserId,
      authorizedByProfessionalId: confirmation.authorizedByProfessionalId,
      authorizedByName: confirmation.authorizedByName,
      authorizedAt: new Date().toISOString(),
    },
  };
}

export interface BlockAffectedAppointmentItem {
  appointment: Appointment;
  patientName: string;
  professionalName: string;
}

/**
 * Finds existing non-cancelled appointments overlapping a proposed schedule block
 * so the user receives an explicit warning without auto-cancelling anything.
 */
export function findAffectedAppointmentsForBlock(params: {
  organizationId: EntityId;
  candidate: ScheduleBlockInput;
  appointments: Appointment[];
  patients: Patient[];
  professionals: Professional[];
  timezone?: string;
}): BlockAffectedAppointmentItem[] {
  const {
    organizationId,
    candidate,
    appointments,
    patients,
    professionals,
    timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone,
  } = params;

  if (
    !candidate.startDate ||
    !candidate.endDate ||
    !isValidIsoDate(candidate.startDate) ||
    !isValidIsoDate(candidate.endDate) ||
    candidate.endDate < candidate.startDate
  ) {
    return [];
  }

  const blockRange = getBlockDailyMinuteRange(candidate);
  const patientMap = new Map(patients.map((p) => [p.id, p]));
  const profMap = new Map(professionals.map((p) => [p.id, p]));

  return appointments
    .filter((appt) => {
      if (appt.organizationId !== organizationId) return false;
      if (appt.status === 'cancelado') return false;
      if (candidate.professionalId && appt.professionalId !== candidate.professionalId) {
        return false;
      }
      if (!doesBlockApplyToDate(candidate, appt.date, timezone)) return false;

      const s = timeToMinutes(appt.startTime);
      const e = timeToMinutes(appt.endTime);
      if (s < 0 || e <= s) return false;
      return s < blockRange.endMinutes && e > blockRange.startMinutes;
    })
    .sort((a, b) => {
      const d = a.date.localeCompare(b.date);
      return d !== 0 ? d : a.startTime.localeCompare(b.startTime);
    })
    .map((appt) => ({
      appointment: appt,
      patientName: patientMap.get(appt.patientId)?.fullName ?? 'Paciente',
      professionalName: profMap.get(appt.professionalId)?.name ?? 'Profissional',
    }));
}

export function getBlocksForDate(params: {
  blocks: ScheduleBlock[];
  isoDate: string;
  professionalFilter?: string;
  timezone?: string;
}): ScheduleBlock[] {
  const {
    blocks,
    isoDate,
    professionalFilter = 'all',
    timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone,
  } = params;

  return blocks.filter((b) => {
    if (!doesBlockApplyToDate(b, isoDate, timezone)) return false;
    if (professionalFilter !== 'all') {
      return !b.professionalId || b.professionalId === professionalFilter;
    }
    return true;
  });
}

export function enumerateDatesInRange(startDate: string, endDate: string, maxDays = 62): string[] {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) return [];
  const dates: string[] = [];
  let cursor = startDate;
  while (cursor <= endDate && dates.length < maxDays) {
    dates.push(cursor);
    cursor = addDaysToIsoDate(cursor, 1);
  }
  return dates;
}
