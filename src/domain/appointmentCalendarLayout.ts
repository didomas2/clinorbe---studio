import { timeToMinutes } from '@/src/lib/date';
import { Appointment, AppointmentStatus } from '@/src/types/models';

export interface PositionedAppointmentBlock {
  appointment: Appointment;
  startMinutes: number;
  endMinutes: number;
  columnIndex: number;
  columnCount: number;
  widthPercent: number;
  leftPercent: number;
}

export interface CalendarTimeRange {
  startHour: number;
  endHour: number;
  hours: number[];
  totalMinutes: number;
  startOffsetMinutes: number;
}

export const CALENDAR_HOUR_HEIGHT_PX = 84;

export const APPOINTMENT_BLOCK_STATUS_CLASSES: Record<AppointmentStatus, string> = {
  agendado: 'bg-slate-100/95 text-[#172B3A] border-slate-300 hover:bg-slate-100',
  confirmado: 'bg-emerald-50/95 text-emerald-950 border-emerald-300 hover:bg-emerald-100/70',
  em_atendimento: 'bg-sky-50/95 text-[#142D40] border-sky-300 hover:bg-sky-100/70',
  concluido: 'bg-teal-50/95 text-[#142D40] border-teal-300 hover:bg-teal-100/70',
  cancelado: 'bg-red-50/90 text-red-900 border-red-300 opacity-75 hover:opacity-100',
  nao_compareceu: 'bg-amber-50/80 text-amber-950 border-amber-300 hover:bg-amber-100/70',
};

/**
 * Computes the visible vertical hour window (default 07:00-20:00),
 * automatically expanding if any displayed appointment falls outside.
 */
export function computeCalendarTimeRange(
  appointments: Appointment[],
  defaultStartHour = 7,
  defaultEndHour = 20
): CalendarTimeRange {
  let minMin = defaultStartHour * 60;
  let maxMin = defaultEndHour * 60;

  for (const appt of appointments) {
    const s = timeToMinutes(appt.startTime);
    const e = timeToMinutes(appt.endTime);
    if (s >= 0 && s < minMin) minMin = Math.floor(s / 60) * 60;
    if (e > maxMin) maxMin = Math.ceil(e / 60) * 60;
  }

  const startHour = Math.max(0, Math.floor(minMin / 60));
  const endHour = Math.min(24, Math.max(startHour + 1, Math.ceil(maxMin / 60)));
  const hours: number[] = [];
  for (let h = startHour; h < endHour; h++) {
    hours.push(h);
  }

  return {
    startHour,
    endHour,
    hours,
    totalMinutes: (endHour - startHour) * 60,
    startOffsetMinutes: startHour * 60,
  };
}

/**
 * Computes proportional side-by-side column geometry for overlapping appointments
 * within a single day lane (supports 2, 3, or more concurrent blocks without hiding any).
 */
export function computeDailyOverlapLayout(
  appointments: Appointment[]
): PositionedAppointmentBlock[] {
  const validItems = appointments
    .map((appointment) => ({
      appointment,
      startMinutes: timeToMinutes(appointment.startTime),
      endMinutes: timeToMinutes(appointment.endTime),
    }))
    .filter(
      (item) =>
        item.startMinutes >= 0 &&
        item.endMinutes > item.startMinutes
    )
    .sort((a, b) => {
      if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
      if (a.endMinutes !== b.endMinutes) return b.endMinutes - a.endMinutes;
      return a.appointment.id.localeCompare(b.appointment.id);
    });

  if (validItems.length === 0) return [];

  // Partition into connected overlap clusters
  const clusters: Array<typeof validItems> = [];
  let currentCluster: typeof validItems = [];
  let clusterMaxEnd = -1;

  for (const item of validItems) {
    if (currentCluster.length === 0) {
      currentCluster.push(item);
      clusterMaxEnd = item.endMinutes;
    } else if (item.startMinutes < clusterMaxEnd) {
      currentCluster.push(item);
      if (item.endMinutes > clusterMaxEnd) {
        clusterMaxEnd = item.endMinutes;
      }
    } else {
      clusters.push(currentCluster);
      currentCluster = [item];
      clusterMaxEnd = item.endMinutes;
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster);
  }

  const positioned: PositionedAppointmentBlock[] = [];

  for (const cluster of clusters) {
    const colEndTimes: number[] = [];
    const assignedCols: number[] = [];

    for (const item of cluster) {
      let placedCol = -1;
      for (let c = 0; c < colEndTimes.length; c++) {
        if (colEndTimes[c] <= item.startMinutes) {
          placedCol = c;
          colEndTimes[c] = item.endMinutes;
          break;
        }
      }
      if (placedCol === -1) {
        placedCol = colEndTimes.length;
        colEndTimes.push(item.endMinutes);
      }
      assignedCols.push(placedCol);
    }

    const totalCols = Math.max(1, colEndTimes.length);
    const widthPercent = 100 / totalCols;

    cluster.forEach((item, idx) => {
      const col = assignedCols[idx];
      positioned.push({
        appointment: item.appointment,
        startMinutes: item.startMinutes,
        endMinutes: item.endMinutes,
        columnIndex: col,
        columnCount: totalCols,
        widthPercent,
        leftPercent: col * widthPercent,
      });
    });
  }

  return positioned;
}

export interface MonthlyDayMetrics {
  nonCancelledCount: number;
  surgeryCount: number;
  overbookingCount: number;
}

/**
 * Computes per-day metrics for the monthly calendar from existing appointments.
 * Surgeries and authorized overbookings are subsets of nonCancelledCount and are
 * never added again to the total. Cancelled appointments are excluded.
 */
export function computeMonthlyDayMetrics(
  appointments: Appointment[]
): Map<string, MonthlyDayMetrics> {
  const metricsByDate = new Map<string, MonthlyDayMetrics>();

  for (const appt of appointments) {
    if (appt.status === 'cancelado') continue;

    let entry = metricsByDate.get(appt.date);
    if (!entry) {
      entry = {
        nonCancelledCount: 0,
        surgeryCount: 0,
        overbookingCount: 0,
      };
      metricsByDate.set(appt.date, entry);
    }

    entry.nonCancelledCount += 1;
    if (appt.type === 'cirurgia') {
      entry.surgeryCount += 1;
    }
    if (appt.overbooking?.isOverbooking) {
      entry.overbookingCount += 1;
    }
  }

  return metricsByDate;
}
