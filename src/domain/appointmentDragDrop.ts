import { CALENDAR_HOUR_HEIGHT_PX } from '@/src/domain/appointmentCalendarLayout';
import {
  isValidIsoDate,
  isValidTime24h,
  minutesToTime24h,
  timeToMinutes,
} from '@/src/lib/date';
import { Appointment, AppointmentStatus, EntityId, Professional } from '@/src/types/models';

export const DRAG_SNAP_MINUTES = 15;

export const MOVABLE_APPOINTMENT_STATUSES: ReadonlySet<AppointmentStatus> = new Set([
  'agendado',
  'confirmado',
]);

/**
 * Only appointments that have not started/finished/cancelled/missed can be
 * rescheduled via drag and drop.
 */
export function canDragAppointment(appointment: Appointment): boolean {
  if (!MOVABLE_APPOINTMENT_STATUSES.has(appointment.status)) {
    return false;
  }
  const duration = getAppointmentDurationMinutes(appointment);
  return duration > 0;
}

export function getAppointmentDurationMinutes(
  appointment: Pick<Appointment, 'startTime' | 'endTime'>
): number {
  const start = timeToMinutes(appointment.startTime);
  const end = timeToMinutes(appointment.endTime);
  if (start < 0 || end <= start) return 0;
  return end - start;
}

export interface SnappedDropRange {
  startMinutes: number;
  endMinutes: number;
  startTime: string;
  endTime: string;
}

/**
 * Computes a 15-minute snapped time window from a vertical Y offset within a
 * calendar lane while preserving the original appointment duration and valid day bounds.
 */
export function computeSnappedDropRange(params: {
  offsetYPx: number;
  startOffsetMinutes: number;
  endOffsetMinutes: number;
  durationMinutes: number;
  hourHeightPx?: number;
  snapMinutes?: number;
}): SnappedDropRange | null {
  const {
    offsetYPx,
    startOffsetMinutes,
    endOffsetMinutes,
    durationMinutes,
    hourHeightPx = CALENDAR_HOUR_HEIGHT_PX,
    snapMinutes = DRAG_SNAP_MINUTES,
  } = params;

  if (durationMinutes <= 0 || hourHeightPx <= 0 || snapMinutes <= 0) {
    return null;
  }

  const rawStartMinutes = startOffsetMinutes + (offsetYPx / hourHeightPx) * 60;
  const snapped = Math.round(rawStartMinutes / snapMinutes) * snapMinutes;

  const minStart = Math.max(0, startOffsetMinutes);
  const maxDayStart = 23 * 60 + 59 - durationMinutes;
  const maxGridStart = Math.max(minStart, endOffsetMinutes - snapMinutes);
  const maxStart = Math.min(maxDayStart, maxGridStart);

  if (maxStart < minStart) {
    return null;
  }

  const clampedStart = Math.max(minStart, Math.min(maxStart, snapped));
  const endMinutes = clampedStart + durationMinutes;

  if (endMinutes > 23 * 60 + 59 || endMinutes <= clampedStart) {
    return null;
  }

  return {
    startMinutes: clampedStart,
    endMinutes,
    startTime: minutesToTime24h(clampedStart),
    endTime: minutesToTime24h(endMinutes),
  };
}

export function hasEffectiveScheduleChange(
  original: Pick<Appointment, 'date' | 'startTime' | 'endTime' | 'professionalId'>,
  target: {
    date: string;
    startTime: string;
    endTime: string;
    professionalId: EntityId;
  }
): boolean {
  return (
    original.date !== target.date ||
    original.startTime !== target.startTime ||
    original.endTime !== target.endTime ||
    original.professionalId !== target.professionalId
  );
}

export function validateDragDropTargetContext(params: {
  appointment: Appointment;
  newDate: string;
  newStartTime: string;
  newEndTime: string;
  newProfessionalId: EntityId;
  professionals: Professional[];
}): { valid: true; targetProfessional: Professional } | { valid: false; error: string } {
  const { appointment, newDate, newStartTime, newEndTime, newProfessionalId, professionals } =
    params;

  if (!canDragAppointment(appointment)) {
    return {
      valid: false,
      error:
        'Apenas atendimentos com situação Agendado ou Confirmado podem ser movimentados na agenda.',
    };
  }

  if (!isValidIsoDate(newDate)) {
    return { valid: false, error: 'A data de destino selecionada é inválida.' };
  }

  if (!isValidTime24h(newStartTime) || !isValidTime24h(newEndTime)) {
    return { valid: false, error: 'Os horários de destino selecionados são inválidos.' };
  }

  const origDuration = getAppointmentDurationMinutes(appointment);
  const newStart = timeToMinutes(newStartTime);
  const newEnd = timeToMinutes(newEndTime);
  if (origDuration <= 0 || newEnd - newStart !== origDuration) {
    return {
      valid: false,
      error: 'A duração original do atendimento deve ser preservada no reagendamento.',
    };
  }

  const targetProfessional = professionals.find((p) => p.id === newProfessionalId);
  if (!targetProfessional) {
    return { valid: false, error: 'Profissional de destino não encontrado.' };
  }

  if (
    targetProfessional.organizationId !== appointment.organizationId ||
    targetProfessional.clinicId !== appointment.clinicId
  ) {
    return {
      valid: false,
      error:
        'Transferência não permitida: o profissional de destino deve pertencer à mesma organização e clínica.',
    };
  }

  if (!targetProfessional.active) {
    return {
      valid: false,
      error: 'O profissional de destino encontra-se inativo.',
    };
  }

  return { valid: true, targetProfessional };
}
