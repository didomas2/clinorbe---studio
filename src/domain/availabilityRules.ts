import {
  isValidIsoDate,
  isValidTime24h,
  minutesToTime24h,
  timeToMinutes,
  toZonedInstantMs,
} from '@/src/lib/date';
import { DEFAULT_LOCALE_CONFIG, WEEKDAY_LABELS } from '@/src/lib/locale';
import { generateUuid } from '@/src/lib/uuid';
import {
  Appointment,
  AvailabilityPeriod,
  DayAvailabilityConfig,
  EntityId,
  OutOfScheduleAuthorization,
  OutOfScheduleDetail,
  OutOfScheduleReason,
  Professional,
  ProfessionalAvailability,
  WeekdayKey,
} from '@/src/types/models';

export const WEEKDAY_ORDER: readonly WeekdayKey[] = [
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
] as const;

export const VALID_OUT_OF_SCHEDULE_REASONS: ReadonlySet<OutOfScheduleReason> = new Set([
  'urgencia_emergencia',
  'atendimento_extraordinario',
  'procedimento_programado',
  'solicitacao_profissional',
  'outro',
]);

export interface OutOfScheduleConfirmationInput {
  confirmed: boolean;
  reason: OutOfScheduleReason;
  justification?: string;
  authorizedByUserId: EntityId;
  authorizedByProfessionalId?: EntityId;
  authorizedByName?: string;
}

export function createEmptyAvailabilityDays(): Record<WeekdayKey, DayAvailabilityConfig> {
  return {
    mon: { day: 'mon', enabled: false, periods: [] },
    tue: { day: 'tue', enabled: false, periods: [] },
    wed: { day: 'wed', enabled: false, periods: [] },
    thu: { day: 'thu', enabled: false, periods: [] },
    fri: { day: 'fri', enabled: false, periods: [] },
    sat: { day: 'sat', enabled: false, periods: [] },
    sun: { day: 'sun', enabled: false, periods: [] },
  };
}

export function createDefaultStandardAvailabilityDays(): Record<WeekdayKey, DayAvailabilityConfig> {
  const weekdayPeriods = (): AvailabilityPeriod[] => [
    { id: generateUuid(), startTime: '08:00', endTime: '12:00', label: 'Manhã' },
    { id: generateUuid(), startTime: '14:00', endTime: '18:00', label: 'Tarde' },
  ];

  return {
    mon: { day: 'mon', enabled: true, periods: weekdayPeriods() },
    tue: { day: 'tue', enabled: true, periods: weekdayPeriods() },
    wed: { day: 'wed', enabled: true, periods: weekdayPeriods() },
    thu: { day: 'thu', enabled: true, periods: weekdayPeriods() },
    fri: { day: 'fri', enabled: true, periods: weekdayPeriods() },
    sat: {
      day: 'sat',
      enabled: true,
      periods: [{ id: generateUuid(), startTime: '08:00', endTime: '12:00', label: 'Manhã' }],
    },
    sun: { day: 'sun', enabled: false, periods: [] },
  };
}

export function getWeekdayKeyFromIsoDate(
  isoDate: string,
  timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone
): WeekdayKey {
  if (!isValidIsoDate(isoDate)) return 'mon';
  const noonMs = toZonedInstantMs(isoDate, '12:00', timezone);
  const dateObj =
    noonMs !== null
      ? new Date(noonMs)
      : (() => {
          const [y, m, d] = isoDate.split('-').map(Number);
          return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
        })();

  try {
    const short = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'short',
    }).format(dateObj);
    switch (short) {
      case 'Mon':
        return 'mon';
      case 'Tue':
        return 'tue';
      case 'Wed':
        return 'wed';
      case 'Thu':
        return 'thu';
      case 'Fri':
        return 'fri';
      case 'Sat':
        return 'sat';
      case 'Sun':
        return 'sun';
    }
  } catch {
    // Fallback to UTC day
  }

  const day = dateObj.getUTCDay();
  const map: WeekdayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return map[day] ?? 'mon';
}

export interface MergedAvailabilityInterval {
  startMinutes: number;
  endMinutes: number;
  startTime: string;
  endTime: string;
}

/**
 * Sorts periods by start time and merges consecutive (touching) intervals.
 * Example: 08:00-12:00 + 12:00-16:00 becomes [08:00, 16:00].
 */
export function mergeConsecutivePeriods(
  periods: AvailabilityPeriod[]
): MergedAvailabilityInterval[] {
  const normalized = periods
    .map((p) => ({
      startMinutes: timeToMinutes(p.startTime),
      endMinutes: timeToMinutes(p.endTime),
    }))
    .filter((p) => p.startMinutes >= 0 && p.endMinutes > p.startMinutes)
    .sort((a, b) => a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes);

  if (normalized.length === 0) return [];

  const merged: MergedAvailabilityInterval[] = [];
  for (const item of normalized) {
    const last = merged[merged.length - 1];
    if (!last || item.startMinutes > last.endMinutes) {
      merged.push({
        startMinutes: item.startMinutes,
        endMinutes: item.endMinutes,
        startTime: minutesToTime24h(item.startMinutes),
        endTime: minutesToTime24h(item.endMinutes),
      });
    } else if (item.endMinutes > last.endMinutes) {
      last.endMinutes = item.endMinutes;
      last.endTime = minutesToTime24h(item.endMinutes);
    }
  }
  return merged;
}

export interface AvailabilityValidationResult {
  valid: boolean;
  errorsByDay: Partial<Record<WeekdayKey, string>>;
  firstError?: string;
}

export function validateAvailabilityDays(
  days: Record<WeekdayKey, DayAvailabilityConfig>
): AvailabilityValidationResult {
  const errorsByDay: Partial<Record<WeekdayKey, string>> = {};

  for (const dayKey of WEEKDAY_ORDER) {
    const dayCfg = days[dayKey];
    const dayLabel = WEEKDAY_LABELS[dayKey] ?? dayKey;
    if (!dayCfg) {
      errorsByDay[dayKey] = `Configuração ausente para ${dayLabel}.`;
      continue;
    }

    if (!dayCfg.enabled) {
      continue;
    }

    if (!dayCfg.periods || dayCfg.periods.length === 0) {
      errorsByDay[dayKey] = `${dayLabel}: informe ao menos um período de atendimento ou marque como sem expediente.`;
      continue;
    }

    const parsed: Array<{ start: number; end: number; startTime: string; endTime: string }> = [];
    let dayError = '';

    for (const p of dayCfg.periods) {
      if (!isValidTime24h(p.startTime) || !isValidTime24h(p.endTime)) {
        dayError = `${dayLabel}: informe horários válidos no formato 24h.`;
        break;
      }
      const start = timeToMinutes(p.startTime);
      const end = timeToMinutes(p.endTime);
      if (end <= start) {
        dayError = `${dayLabel}: o horário final (${p.endTime}) deve ser posterior ao inicial (${p.startTime}), sem atravessar a meia-noite.`;
        break;
      }
      parsed.push({ start, end, startTime: p.startTime, endTime: p.endTime });
    }

    if (!dayError) {
      parsed.sort((a, b) => a.start - b.start || a.end - b.end);
      for (let i = 1; i < parsed.length; i++) {
        const prev = parsed[i - 1];
        const curr = parsed[i];
        // Consecutive periods (curr.start === prev.end) are permitted; strict overlap is blocked
        if (curr.start < prev.end) {
          dayError = `${dayLabel}: os períodos ${prev.startTime}–${prev.endTime} e ${curr.startTime}–${curr.endTime} estão sobrepostos.`;
          break;
        }
      }
    }

    if (dayError) {
      errorsByDay[dayKey] = dayError;
    }
  }

  const firstError = Object.values(errorsByDay)[0];
  return {
    valid: !firstError,
    errorsByDay,
    firstError,
  };
}

export interface AvailabilityEvaluation {
  configured: boolean;
  withinSchedule: boolean;
  weekday: WeekdayKey;
  dayHasShift: boolean;
  regularPeriods: AvailabilityPeriod[];
  outOfScheduleSummary: string;
}

export function evaluateAppointmentAvailability(params: {
  professionalId: EntityId;
  organizationId?: EntityId;
  date: string;
  startTime: string;
  endTime: string;
  availabilities?: ProfessionalAvailability[];
  timezone?: string;
}): AvailabilityEvaluation {
  const {
    professionalId,
    organizationId,
    date,
    startTime,
    endTime,
    availabilities = [],
    timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone,
  } = params;

  const weekday = getWeekdayKeyFromIsoDate(date, timezone);
  const availability = availabilities.find(
    (a) =>
      a.professionalId === professionalId &&
      (!organizationId || a.organizationId === organizationId)
  );

  // Unconfigured professionals preserve previous unconstrained behavior
  if (!availability) {
    return {
      configured: false,
      withinSchedule: true,
      weekday,
      dayHasShift: true,
      regularPeriods: [],
      outOfScheduleSummary: '',
    };
  }

  const dayCfg = availability.days[weekday];
  if (!dayCfg || !dayCfg.enabled || dayCfg.periods.length === 0) {
    return {
      configured: true,
      withinSchedule: false,
      weekday,
      dayHasShift: false,
      regularPeriods: [],
      outOfScheduleSummary: `${WEEKDAY_LABELS[weekday]} sem expediente regular (${startTime}–${endTime})`,
    };
  }

  const sortedPeriods = [...dayCfg.periods].sort((a, b) =>
    a.startTime.localeCompare(b.startTime)
  );
  const merged = mergeConsecutivePeriods(sortedPeriods);
  const apptStart = timeToMinutes(startTime);
  const apptEnd = timeToMinutes(endTime);

  const isFullyCovered =
    apptStart >= 0 &&
    apptEnd > apptStart &&
    merged.some((interval) => apptStart >= interval.startMinutes && apptEnd <= interval.endMinutes);

  if (isFullyCovered) {
    return {
      configured: true,
      withinSchedule: true,
      weekday,
      dayHasShift: true,
      regularPeriods: sortedPeriods,
      outOfScheduleSummary: '',
    };
  }

  // Build concise description of uncovered portion
  const uncoveredRanges: string[] = [];
  let cursor = apptStart;
  for (const interval of merged) {
    if (interval.endMinutes <= cursor) continue;
    if (interval.startMinutes >= apptEnd) break;
    if (cursor < interval.startMinutes) {
      uncoveredRanges.push(
        `${minutesToTime24h(cursor)}–${minutesToTime24h(Math.min(apptEnd, interval.startMinutes))}`
      );
    }
    cursor = Math.max(cursor, interval.endMinutes);
  }
  if (cursor < apptEnd) {
    uncoveredRanges.push(`${minutesToTime24h(cursor)}–${minutesToTime24h(apptEnd)}`);
  }

  const uncoveredText = uncoveredRanges.length > 0 ? uncoveredRanges.join(', ') : `${startTime}–${endTime}`;
  return {
    configured: true,
    withinSchedule: false,
    weekday,
    dayHasShift: true,
    regularPeriods: sortedPeriods,
    outOfScheduleSummary: `Período fora da disponibilidade regular: ${uncoveredText}`,
  };
}

export function buildOutOfScheduleDetail(params: {
  evaluation: AvailabilityEvaluation;
  professional?: Professional;
  professionalId: EntityId;
  date: string;
  startTime: string;
  endTime: string;
}): OutOfScheduleDetail {
  const { evaluation, professional, professionalId, date, startTime, endTime } = params;
  return {
    professionalId,
    professionalName: professional?.name ?? 'Profissional',
    date,
    intendedStartTime: startTime,
    intendedEndTime: endTime,
    regularPeriods: evaluation.regularPeriods,
    dayHasShift: evaluation.dayHasShift,
    outOfScheduleSummary: evaluation.outOfScheduleSummary,
  };
}

export function resolveOutOfScheduleAuthorization(params: {
  confirmation: OutOfScheduleConfirmationInput;
  evaluation: AvailabilityEvaluation;
}): { errors: Record<string, string>; resolved?: OutOfScheduleAuthorization } {
  const { confirmation, evaluation } = params;
  const errors: Record<string, string> = {};

  if (!VALID_OUT_OF_SCHEDULE_REASONS.has(confirmation.reason)) {
    errors.outOfScheduleReason = 'Selecione o motivo do atendimento fora do expediente.';
  }
  if (confirmation.reason === 'outro' && !confirmation.justification?.trim()) {
    errors.outOfScheduleJustification =
      'Informe uma justificativa textual para o motivo selecionado.';
  }
  if (!confirmation.authorizedByUserId) {
    errors.outOfScheduleAuth = 'Identificação do responsável demonstrativo ausente.';
  }

  if (Object.keys(errors).length > 0) {
    return { errors };
  }

  return {
    errors,
    resolved: {
      authorized: true,
      reason: confirmation.reason,
      justification: confirmation.justification?.trim() || undefined,
      authorizedByUserId: confirmation.authorizedByUserId,
      authorizedByProfessionalId: confirmation.authorizedByProfessionalId,
      authorizedByName: confirmation.authorizedByName,
      authorizedAt: new Date().toISOString(),
      outOfScheduleSummary: evaluation.outOfScheduleSummary,
    },
  };
}

export interface UnavailableTimeBand {
  startMinutes: number;
  endMinutes: number;
}

export interface DayVisualAvailability {
  configured: boolean;
  dayHasShift: boolean;
  regularPeriods: AvailabilityPeriod[];
  unavailableBands: UnavailableTimeBand[];
}

export function computeDayVisualAvailability(params: {
  professionalId: EntityId;
  isoDate: string;
  startOffsetMinutes: number;
  endOffsetMinutes: number;
  availabilities?: ProfessionalAvailability[];
  timezone?: string;
}): DayVisualAvailability {
  const {
    professionalId,
    isoDate,
    startOffsetMinutes,
    endOffsetMinutes,
    availabilities = [],
    timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone,
  } = params;

  const availability = availabilities.find((a) => a.professionalId === professionalId);
  if (!availability) {
    return {
      configured: false,
      dayHasShift: true,
      regularPeriods: [],
      unavailableBands: [],
    };
  }

  const weekday = getWeekdayKeyFromIsoDate(isoDate, timezone);
  const dayCfg = availability.days[weekday];

  if (!dayCfg || !dayCfg.enabled || dayCfg.periods.length === 0) {
    return {
      configured: true,
      dayHasShift: false,
      regularPeriods: [],
      unavailableBands: [{ startMinutes: startOffsetMinutes, endMinutes: endOffsetMinutes }],
    };
  }

  const sortedPeriods = [...dayCfg.periods].sort((a, b) =>
    a.startTime.localeCompare(b.startTime)
  );
  const merged = mergeConsecutivePeriods(sortedPeriods);
  const unavailableBands: UnavailableTimeBand[] = [];

  let cursor = startOffsetMinutes;
  for (const interval of merged) {
    if (interval.endMinutes <= cursor) continue;
    if (interval.startMinutes >= endOffsetMinutes) break;
    if (cursor < interval.startMinutes) {
      unavailableBands.push({
        startMinutes: cursor,
        endMinutes: Math.min(endOffsetMinutes, interval.startMinutes),
      });
    }
    cursor = Math.max(cursor, interval.endMinutes);
  }

  if (cursor < endOffsetMinutes) {
    unavailableBands.push({
      startMinutes: cursor,
      endMinutes: endOffsetMinutes,
    });
  }

  return {
    configured: true,
    dayHasShift: true,
    regularPeriods: sortedPeriods,
    unavailableBands,
  };
}

/**
 * Finds future non-cancelled/non-completed appointments for a professional
 * that fall outside a proposed weekly availability configuration.
 */
export function findAffectedFutureAppointmentsForAvailability(params: {
  professionalId: EntityId;
  organizationId: EntityId;
  days: Record<WeekdayKey, DayAvailabilityConfig>;
  appointments: Appointment[];
  todayIso: string;
  timezone?: string;
}): Appointment[] {
  const { professionalId, organizationId, days, appointments, todayIso, timezone } = params;
  const mockAvailability: ProfessionalAvailability = {
    id: 'preview',
    organizationId,
    clinicId: '',
    professionalId,
    days,
    createdAt: '',
    updatedAt: '',
  };

  return appointments
    .filter((appt) => {
      if (appt.organizationId !== organizationId) return false;
      if (appt.professionalId !== professionalId) return false;
      if (
        appt.status === 'cancelado' ||
        appt.status === 'concluido' ||
        appt.status === 'nao_compareceu'
      ) {
        return false;
      }
      if (appt.date < todayIso) return false;

      const evalRes = evaluateAppointmentAvailability({
        professionalId,
        organizationId,
        date: appt.date,
        startTime: appt.startTime,
        endTime: appt.endTime,
        availabilities: [mockAvailability],
        timezone,
      });

      return evalRes.configured && !evalRes.withinSchedule;
    })
    .sort((a, b) => {
      const d = a.date.localeCompare(b.date);
      return d !== 0 ? d : a.startTime.localeCompare(b.startTime);
    });
}
