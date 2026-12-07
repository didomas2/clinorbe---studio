import { addDaysToIsoDate, isValidCivilDate, timeToMinutes } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import type { AnalyticsGlobalFilters, KpiDataBasis } from '@/src/types/analytics';
import type { Appointment, EntityId, ScheduleBlock, WeekdayKey } from '@/src/types/models';

const WEEKDAY_KEYS: WeekdayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function getWeekdayKeyFromIso(isoDate: string): WeekdayKey {
  const [y, m, d] = isoDate.split('-').map(Number);
  return WEEKDAY_KEYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export interface MergedIntervalResult {
  mergedMinutes: number;
  rawMinutes: number;
  overlapMinutesAvoided: number;
}

/**
 * Une intervalos de tempo sobrepostos em minutos [start, end) para evitar dupla contagem
 * quando existem encaixes ou agendamentos simultâneos para o mesmo profissional no mesmo dia.
 * Teste obrigatório 2: dois agendamentos simultâneos de 1h = 1h ocupada (60 min), nunca 2h.
 */
export function mergeAppointmentIntervalsMinutes(
  intervals: Array<[number, number]>
): MergedIntervalResult {
  const valid = intervals.filter(
    ([start, end]) => Number.isFinite(start) && Number.isFinite(end) && end > start
  );
  if (valid.length === 0) {
    return { mergedMinutes: 0, rawMinutes: 0, overlapMinutesAvoided: 0 };
  }

  const sorted = [...valid].sort((a, b) => a[0] - b[0]);
  let rawMinutes = 0;
  for (const [s, e] of sorted) {
    rawMinutes += e - s;
  }

  const merged: Array<[number, number]> = [[sorted[0][0], sorted[0][1]]];
  for (let i = 1; i < sorted.length; i += 1) {
    const [curStart, curEnd] = sorted[i];
    const last = merged[merged.length - 1];
    if (curStart <= last[1]) {
      last[1] = Math.max(last[1], curEnd);
    } else {
      merged.push([curStart, curEnd]);
    }
  }

  const mergedMinutes = merged.reduce((sum, [s, e]) => sum + (e - s), 0);
  return {
    mergedMinutes,
    rawMinutes,
    overlapMinutesAvoided: Math.max(0, rawMinutes - mergedMinutes),
  };
}

/**
 * Subtrai intervalos bloqueados de uma lista de intervalos disponíveis.
 */
function subtractBlockedIntervals(
  available: Array<[number, number]>,
  blocked: Array<[number, number]>
): Array<[number, number]> {
  if (available.length === 0 || blocked.length === 0) return available;
  let current = available;
  for (const [bStart, bEnd] of blocked) {
    if (bEnd <= bStart) continue;
    const next: Array<[number, number]> = [];
    for (const [aStart, aEnd] of current) {
      if (bEnd <= aStart || bStart >= aEnd) {
        next.push([aStart, aEnd]);
      } else {
        if (bStart > aStart) next.push([aStart, bStart]);
        if (bEnd < aEnd) next.push([bEnd, aEnd]);
      }
    }
    current = next;
  }
  return current;
}

/**
 * Calcula taxa de ocupação percentual com 2 casas decimais.
 * Teste obrigatório 1: 30h ocupadas (1800 min) / 40h disponíveis (2400 min) = 75%.
 * Retorna null quando horas disponíveis <= 0 (nunca Infinity/NaN ou 0 artificial).
 */
export function computeOccupancyRatePercent(
  occupiedMinutes: number,
  availableMinutes: number
): number | null {
  if (!Number.isFinite(availableMinutes) || availableMinutes <= 0) {
    return null;
  }
  const safeOccupied = Math.max(0, Number.isFinite(occupiedMinutes) ? occupiedMinutes : 0);
  return Math.round((safeOccupied / availableMinutes) * 10000) / 100;
}

function roundTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

function blockAppliesToDate(block: ScheduleBlock, dateIso: string): boolean {
  if (!isValidCivilDate(block.startDate) || !isValidCivilDate(block.endDate)) return false;
  if (dateIso < block.startDate || dateIso > block.endDate) return false;
  if (block.recurrence === 'weekly') {
    const weekday = getWeekdayKeyFromIso(dateIso);
    return (block.recurrenceWeekdays ?? []).includes(weekday);
  }
  return true;
}

function listCivilDatesInclusive(startIso: string, endIso: string, maxDays = 366): string[] {
  if (!isValidCivilDate(startIso) || !isValidCivilDate(endIso) || startIso > endIso) return [];
  const dates: string[] = [];
  let cursor = startIso;
  let guard = 0;
  while (cursor <= endIso && guard < maxDays) {
    dates.push(cursor);
    cursor = addDaysToIsoDate(cursor, 1);
    guard += 1;
  }
  return dates;
}

export interface ProfessionalProductivityRow {
  professionalId: EntityId;
  professionalName: string;
  specialty: string;
  availableMinutes: number;
  availableHours: number;
  hasAvailabilityConfigured: boolean;
  scheduledMinutes: number;
  scheduledHours: number;
  attendedMinutes: number;
  attendedHours: number;
  overlapMinutesAvoided: number;
  occupancyRatePercent: number | null;
  attendanceOccupancyRatePercent: number | null;
  totalAppointmentsCount: number;
  scheduledActiveCount: number;
  attendedCount: number;
  noShowCount: number;
  noShowRatePercent: number | null;
  cancelledCount: number;
  cancellationRatePercent: number | null;
  newlyAttendedPatientsCount: number;
}

export interface AgendaProductivityMetrics {
  periodStart: string;
  periodEnd: string;
  availableHours: number;
  availableMinutes: number;
  hasAvailabilityConfigured: boolean;
  scheduledHours: number;
  scheduledMinutes: number;
  attendedHours: number;
  attendedMinutes: number;
  overlapMinutesAvoided: number;
  occupancyRatePercent: number | null;
  occupancyDataBasis: KpiDataBasis;
  attendanceOccupancyRatePercent: number | null;
  totalAppointmentsCount: number;
  scheduledActiveCount: number;
  attendedCount: number;
  noShowCount: number;
  noShowRatePercent: number | null;
  cancelledCount: number;
  cancellationRatePercent: number | null;
  /** Pacientes com PRIMEIRO atendimento concluído no período (distinto de cadastro no sistema). */
  newlyAttendedPatientsCount: number;
  perProfessional: ProfessionalProductivityRow[];
  methodologyNotes: string[];
}

export function computeAgendaProductivityMetrics(
  snapshot: ClinicDataSnapshot,
  filters: AnalyticsGlobalFilters
): AgendaProductivityMetrics {
  const { periodStart, periodEnd, professionalId, specialty, serviceLocationId, payerType } = filters;
  const activeProfFilter = professionalId && professionalId !== 'all' ? professionalId : undefined;
  const activeSpecialtyFilter = specialty && specialty !== 'all' ? specialty : undefined;
  const activeLocationFilter =
    serviceLocationId && serviceLocationId !== 'all' ? serviceLocationId : undefined;
  const activePayerFilter = payerType && payerType !== 'all' ? payerType : undefined;

  const eligibleProfessionals = snapshot.professionals.filter((p) => {
    if (!p.active) return false;
    if (activeProfFilter && p.id !== activeProfFilter) return false;
    if (activeSpecialtyFilter && p.specialty !== activeSpecialtyFilter) return false;
    return true;
  });

  const eligibleProfIds = new Set(eligibleProfessionals.map((p) => p.id));
  const availByProf = new Map(
    (snapshot.professionalAvailabilities ?? []).map((a) => [a.professionalId, a])
  );
  const restrictiveBlocks = (snapshot.scheduleBlocks ?? []).filter(
    (b) => b.modality === 'restritivo'
  );

  const datesInPeriod = listCivilDatesInclusive(periodStart, periodEnd);

  // First completed appointment date per patient across entire history (to identify newly attended patients cleanly)
  const firstCompletedDateByPatient = new Map<
    EntityId,
    { date: string; professionalId: EntityId; serviceLocationId?: EntityId; billingType?: string }
  >();
  const allCompleted = [...(snapshot.appointments ?? [])]
    .filter((a) => a.status === 'concluido' && isValidCivilDate(a.date))
    .sort((a, b) => {
      const cmp = a.date.localeCompare(b.date);
      if (cmp !== 0) return cmp;
      return a.startTime.localeCompare(b.startTime);
    });

  for (const appt of allCompleted) {
    if (!firstCompletedDateByPatient.has(appt.patientId)) {
      firstCompletedDateByPatient.set(appt.patientId, {
        date: appt.date,
        professionalId: appt.professionalId,
        serviceLocationId: appt.serviceLocationId,
        billingType: appt.billingType,
      });
    }
  }

  const matchesPayer = (billingType?: string): boolean => {
    if (!activePayerFilter) return true;
    if (activePayerFilter === 'convenio') {
      return billingType === 'convenio' || billingType === 'misto';
    }
    return !billingType || billingType === 'particular';
  };

  // Group period appointments by professional
  const periodAppointments = (snapshot.appointments ?? []).filter((a) => {
    if (!isValidCivilDate(a.date) || a.date < periodStart || a.date > periodEnd) return false;
    if (!eligibleProfIds.has(a.professionalId)) return false;
    if (activeLocationFilter && a.serviceLocationId !== activeLocationFilter) return false;
    if (!matchesPayer(a.billingType)) return false;
    return true;
  });

  const apptsByProf = new Map<EntityId, Appointment[]>();
  for (const a of periodAppointments) {
    const list = apptsByProf.get(a.professionalId) ?? [];
    list.push(a);
    apptsByProf.set(a.professionalId, list);
  }

  const perProfessional: ProfessionalProductivityRow[] = [];

  for (const prof of eligibleProfessionals) {
    const availConfig = availByProf.get(prof.id);
    let profAvailableMinutes = 0;
    let hasAvailabilityConfigured = false;

    if (availConfig) {
      for (const dateIso of datesInPeriod) {
        const weekday = getWeekdayKeyFromIso(dateIso);
        const dayCfg = availConfig.days[weekday];
        if (!dayCfg || !dayCfg.enabled || dayCfg.periods.length === 0) continue;
        hasAvailabilityConfigured = true;

        const dayAvailableIntervals: Array<[number, number]> = [];
        for (const period of dayCfg.periods) {
          const s = timeToMinutes(period.startTime);
          const e = timeToMinutes(period.endTime);
          if (e > s) dayAvailableIntervals.push([s, e]);
        }

        // Subtract restrictive blocks applying to clinic or this professional on dateIso
        const dayBlocks = restrictiveBlocks.filter(
          (b) => (!b.professionalId || b.professionalId === prof.id) && blockAppliesToDate(b, dateIso)
        );
        const blockedIntervals: Array<[number, number]> = [];
        for (const blk of dayBlocks) {
          if (blk.allDay) {
            blockedIntervals.push([0, 24 * 60]);
          } else if (blk.startTime && blk.endTime) {
            const bs = timeToMinutes(blk.startTime);
            const be = timeToMinutes(blk.endTime);
            if (be > bs) blockedIntervals.push([bs, be]);
          }
        }

        const effectiveIntervals = subtractBlockedIntervals(dayAvailableIntervals, blockedIntervals);
        profAvailableMinutes += mergeAppointmentIntervalsMinutes(effectiveIntervals).mergedMinutes;
      }
    }

    const profAppts = apptsByProf.get(prof.id) ?? [];
    const scheduledBuckets = new Map<string, Array<[number, number]>>();
    const attendedBuckets = new Map<string, Array<[number, number]>>();

    let scheduledActiveCount = 0;
    let attendedCount = 0;
    let noShowCount = 0;
    let cancelledCount = 0;

    for (const appt of profAppts) {
      if (appt.status === 'cancelado') {
        cancelledCount += 1;
        continue;
      }
      if (appt.status === 'nao_compareceu') {
        noShowCount += 1;
        continue;
      }
      scheduledActiveCount += 1;
      const startMin = timeToMinutes(appt.startTime);
      const endMin = timeToMinutes(appt.endTime);
      if (endMin > startMin) {
        const list = scheduledBuckets.get(appt.date) ?? [];
        list.push([startMin, endMin]);
        scheduledBuckets.set(appt.date, list);

        if (appt.status === 'concluido') {
          attendedCount += 1;
          const attList = attendedBuckets.get(appt.date) ?? [];
          attList.push([startMin, endMin]);
          attendedBuckets.set(appt.date, attList);
        }
      } else if (appt.status === 'concluido') {
        attendedCount += 1;
      }
    }

    let profScheduledMinutes = 0;
    let profOverlapAvoided = 0;
    for (const intervals of scheduledBuckets.values()) {
      const merged = mergeAppointmentIntervalsMinutes(intervals);
      profScheduledMinutes += merged.mergedMinutes;
      profOverlapAvoided += merged.overlapMinutesAvoided;
    }

    let profAttendedMinutes = 0;
    for (const intervals of attendedBuckets.values()) {
      profAttendedMinutes += mergeAppointmentIntervalsMinutes(intervals).mergedMinutes;
    }

    let profNewPatients = 0;
    for (const info of firstCompletedDateByPatient.values()) {
      if (
        info.professionalId === prof.id &&
        info.date >= periodStart &&
        info.date <= periodEnd &&
        (!activeLocationFilter || info.serviceLocationId === activeLocationFilter) &&
        matchesPayer(info.billingType)
      ) {
        profNewPatients += 1;
      }
    }

    const totalAppts = profAppts.length;
    const nonCancelledCount = totalAppts - cancelledCount;

    perProfessional.push({
      professionalId: prof.id,
      professionalName: prof.name,
      specialty: prof.specialty,
      availableMinutes: profAvailableMinutes,
      availableHours: roundTwo(profAvailableMinutes / 60),
      hasAvailabilityConfigured,
      scheduledMinutes: profScheduledMinutes,
      scheduledHours: roundTwo(profScheduledMinutes / 60),
      attendedMinutes: profAttendedMinutes,
      attendedHours: roundTwo(profAttendedMinutes / 60),
      overlapMinutesAvoided: profOverlapAvoided,
      occupancyRatePercent: computeOccupancyRatePercent(profScheduledMinutes, profAvailableMinutes),
      attendanceOccupancyRatePercent: computeOccupancyRatePercent(
        profAttendedMinutes,
        profAvailableMinutes
      ),
      totalAppointmentsCount: totalAppts,
      scheduledActiveCount,
      attendedCount,
      noShowCount,
      noShowRatePercent:
        nonCancelledCount > 0 ? roundTwo((noShowCount / nonCancelledCount) * 100) : null,
      cancelledCount,
      cancellationRatePercent:
        totalAppts > 0 ? roundTwo((cancelledCount / totalAppts) * 100) : null,
      newlyAttendedPatientsCount: profNewPatients,
    });
  }

  const totalAvailableMinutes = perProfessional.reduce((s, r) => s + r.availableMinutes, 0);
  const totalScheduledMinutes = perProfessional.reduce((s, r) => s + r.scheduledMinutes, 0);
  const totalAttendedMinutes = perProfessional.reduce((s, r) => s + r.attendedMinutes, 0);
  const totalOverlapAvoided = perProfessional.reduce((s, r) => s + r.overlapMinutesAvoided, 0);
  const totalAppointmentsCount = perProfessional.reduce((s, r) => s + r.totalAppointmentsCount, 0);
  const scheduledActiveCount = perProfessional.reduce((s, r) => s + r.scheduledActiveCount, 0);
  const attendedCount = perProfessional.reduce((s, r) => s + r.attendedCount, 0);
  const noShowCount = perProfessional.reduce((s, r) => s + r.noShowCount, 0);
  const cancelledCount = perProfessional.reduce((s, r) => s + r.cancelledCount, 0);
  const hasAnyAvailability = perProfessional.some((r) => r.hasAvailabilityConfigured);

  let newlyAttendedPatientsCount = 0;
  for (const info of firstCompletedDateByPatient.values()) {
    if (
      eligibleProfIds.has(info.professionalId) &&
      info.date >= periodStart &&
      info.date <= periodEnd &&
      (!activeLocationFilter || info.serviceLocationId === activeLocationFilter) &&
      matchesPayer(info.billingType)
    ) {
      newlyAttendedPatientsCount += 1;
    }
  }

  const nonCancelledTotal = totalAppointmentsCount - cancelledCount;
  const occupancyRatePercent = computeOccupancyRatePercent(
    totalScheduledMinutes,
    totalAvailableMinutes
  );
  const attendanceOccupancyRatePercent = computeOccupancyRatePercent(
    totalAttendedMinutes,
    totalAvailableMinutes
  );

  return {
    periodStart,
    periodEnd,
    availableHours: roundTwo(totalAvailableMinutes / 60),
    availableMinutes: totalAvailableMinutes,
    hasAvailabilityConfigured: hasAnyAvailability,
    scheduledHours: roundTwo(totalScheduledMinutes / 60),
    scheduledMinutes: totalScheduledMinutes,
    attendedHours: roundTwo(totalAttendedMinutes / 60),
    attendedMinutes: totalAttendedMinutes,
    overlapMinutesAvoided: totalOverlapAvoided,
    occupancyRatePercent,
    occupancyDataBasis: occupancyRatePercent === null ? 'indisponivel' : 'apurado',
    attendanceOccupancyRatePercent,
    totalAppointmentsCount,
    scheduledActiveCount,
    attendedCount,
    noShowCount,
    noShowRatePercent:
      nonCancelledTotal > 0 ? roundTwo((noShowCount / nonCancelledTotal) * 100) : null,
    cancelledCount,
    cancellationRatePercent:
      totalAppointmentsCount > 0 ? roundTwo((cancelledCount / totalAppointmentsCount) * 100) : null,
    newlyAttendedPatientsCount,
    perProfessional,
    methodologyNotes: [
      'Horas agendadas e horas efetivamente atendidas aplicam união de intervalos por profissional/dia: encaixes simultâneos não são contados em duplicidade.',
      'Agendamentos cancelados e faltas (no-show) são excluídos das horas ocupadas.',
      'Horas disponíveis consideram as disponibilidades semanais configuradas descontando bloqueios restritivos no período.',
      'Novos pacientes atendidos contabiliza pacientes cujo primeiro atendimento com status "Concluído" ocorreu no período (distinto da data de cadastro).',
    ],
  };
}
