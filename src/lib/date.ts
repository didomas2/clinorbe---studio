import { DEFAULT_LOCALE_CONFIG } from './locale';

export function getTodayIsoDate(timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function getNowLocalDateTimeInput(timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone): string {
  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);

    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    const hour = map.hour === '24' ? '00' : map.hour;
    return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}`;
  } catch {
    return new Date().toISOString().slice(0, 16);
  }
}

export function getCurrentTime24hInTimezone(
  timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone
): string {
  const local = getNowLocalDateTimeInput(timezone);
  return local.slice(11, 16);
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

export function diffIsoDays(startIso: string, endIso: string): number {
  const [sY, sM, sD] = startIso.split('-').map(Number);
  const [eY, eM, eD] = endIso.split('-').map(Number);
  const sMs = Date.UTC(sY, sM - 1, sD);
  const eMs = Date.UTC(eY, eM - 1, eD);
  return Math.round((eMs - sMs) / (1000 * 60 * 60 * 24));
}

export function getWeekStartIso(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = date.getUTCDay(); // 0 (Sun) - 6 (Sat)
  // Start week on Monday
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  return addDaysToIsoDate(isoDate, diffToMonday);
}

export function getWeekDates(anchorIsoDate: string): string[] {
  const monday = getWeekStartIso(anchorIsoDate);
  return Array.from({ length: 7 }, (_, i) => addDaysToIsoDate(monday, i));
}

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export function getWeekdayKeyFromIsoDate(
  isoDate: string
): (typeof WEEKDAY_KEYS)[number] {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return WEEKDAY_KEYS[date.getUTCDay()] ?? 'mon';
}

export function getDaysInMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export function addMonthsToIsoDate(isoDate: string, deltaMonths: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthZeroBased = ((totalMonths % 12) + 12) % 12;
  const targetMonth = targetMonthZeroBased + 1;
  const maxDay = getDaysInMonth(targetYear, targetMonth);
  const clampedDay = Math.min(day, maxDay);
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export interface MonthGridDay {
  date: string;
  dayNumber: number;
  isCurrentMonth: boolean;
}

export interface MonthGridData {
  year: number;
  month: number;
  weeksCount: number;
  days: MonthGridDay[];
}

export function getMonthGridDates(anchorIsoDate: string): MonthGridData {
  const [year, month] = anchorIsoDate.split('-').map(Number);
  const monthPrefix = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
  const firstOfMonth = `${monthPrefix}-01`;
  const lastDay = getDaysInMonth(year, month);
  const lastOfMonth = `${monthPrefix}-${String(lastDay).padStart(2, '0')}`;

  const gridStart = getWeekStartIso(firstOfMonth);
  const lastWeekStart = getWeekStartIso(lastOfMonth);
  const gridEnd = addDaysToIsoDate(lastWeekStart, 6);

  const days: MonthGridDay[] = [];
  let cursor = gridStart;
  while (cursor <= gridEnd) {
    const [, cMonthStr, cDayStr] = cursor.split('-');
    days.push({
      date: cursor,
      dayNumber: Number(cDayStr),
      isCurrentMonth: Number(cMonthStr) === month && cursor.startsWith(monthPrefix),
    });
    cursor = addDaysToIsoDate(cursor, 1);
  }

  return {
    year,
    month,
    weeksCount: Math.ceil(days.length / 7),
    days,
  };
}

export function formatMonthYearPtBr(
  isoDate: string,
  timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone
): string {
  if (!isValidIsoDate(isoDate)) return '—';
  const [year, month] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, 15, 12, 0, 0));
  try {
    const formatted = new Intl.DateTimeFormat(DEFAULT_LOCALE_CONFIG.locale, {
      timeZone: timezone,
      month: 'long',
      year: 'numeric',
    }).format(date);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  } catch {
    return `${String(month).padStart(2, '0')}/${year}`;
  }
}

export function formatIsoDatePtBr(isoDate?: string | null): string {
  if (!isoDate || !isValidIsoDate(isoDate)) return '—';
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

export const formatIsoDateBR = formatIsoDatePtBr;

export function formatLongDatePtBr(
  isoDate: string,
  timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone
): string {
  if (!isValidIsoDate(isoDate)) return '—';
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  try {
    return new Intl.DateTimeFormat(DEFAULT_LOCALE_CONFIG.locale, {
      timeZone: timezone,
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return formatIsoDatePtBr(isoDate);
  }
}

export function formatShortWeekdayPtBr(isoDate: string): { weekday: string; dayMonth: string } {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const weekday = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    timeZone: 'UTC',
  })
    .format(date)
    .replace('.', '');
  return {
    weekday: weekday.charAt(0).toUpperCase() + weekday.slice(1),
    dayMonth: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`,
  };
}

export function formatDateTimePtBr(
  isoDateTime: string,
  timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone
): string {
  if (!isoDateTime) return '—';
  const parsed = new Date(isoDateTime);
  if (Number.isNaN(parsed.getTime())) {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(isoDateTime)) {
      const [d, t] = isoDateTime.split('T');
      return `${formatIsoDatePtBr(d)} às ${t.slice(0, 5)}`;
    }
    return isoDateTime;
  }
  try {
    return new Intl.DateTimeFormat(DEFAULT_LOCALE_CONFIG.locale, {
      timeZone: timezone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(parsed);
  } catch {
    return parsed.toLocaleString('pt-BR');
  }
}

export function calculateAgeFromBirthDate(
  birthDate?: string | null,
  referenceIsoDate = getTodayIsoDate()
): { years: number; months: number; days: number; label: string; detailedLabel: string } | null {
  if (!birthDate || !isValidIsoDate(birthDate) || !isValidIsoDate(referenceIsoDate)) return null;
  const [bY, bM, bD] = birthDate.split('-').map(Number);
  const [rY, rM, rD] = referenceIsoDate.split('-').map(Number);

  const birth = new Date(Date.UTC(bY, bM - 1, bD));
  const ref = new Date(Date.UTC(rY, rM - 1, rD));
  if (Number.isNaN(birth.getTime()) || birth > ref) return null;

  let years = rY - bY;
  let months = rM - bM;
  let days = rD - bD;

  if (days < 0) {
    months -= 1;
    // Days in previous month of reference date
    const prevMonth = rM === 1 ? 12 : rM - 1;
    const prevMonthYear = rM === 1 ? rY - 1 : rY;
    days += getDaysInMonth(prevMonthYear, prevMonth);
  }

  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const yearsText = years === 1 ? '1 ano' : `${years} anos`;
  const monthsText = months === 1 ? '1 mês' : `${months} meses`;
  const daysText = days === 1 ? '1 dia' : `${days} dias`;

  let label: string;
  let detailedLabel: string;

  if (years === 0 && months === 0) {
    label = daysText;
    detailedLabel = daysText;
  } else if (years === 0) {
    label = days > 0 ? `${monthsText} e ${daysText}` : monthsText;
    detailedLabel = label;
  } else if (years < 12) {
    label = months > 0 ? `${yearsText} e ${monthsText}` : yearsText;
    detailedLabel =
      months > 0 && days > 0
        ? `${yearsText}, ${monthsText} e ${daysText}`
        : label;
  } else {
    label = yearsText;
    detailedLabel = months > 0 ? `${yearsText} e ${monthsText}` : yearsText;
  }

  return {
    years,
    months,
    days,
    label,
    detailedLabel,
  };
}

export function isLeapYear(year: number): boolean {
  if (!Number.isInteger(year)) return false;
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export const MIN_SUPPORTED_CIVIL_YEAR = 1900;
export const MAX_SUPPORTED_CIVIL_YEAR = 2100;

/**
 * Validates a civil date in strict YYYY-MM-DD format:
 * checks month existence (1..12), day existence in month, leap years,
 * supported year bounds [1900..2100], and UTC calendar round-trip.
 */
export function isValidIsoDate(isoDate: string): boolean {
  if (typeof isoDate !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (
    !Number.isInteger(year) ||
    year < MIN_SUPPORTED_CIVIL_YEAR ||
    year > MAX_SUPPORTED_CIVIL_YEAR
  ) {
    return false;
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return false;
  }

  const daysInMonth =
    month === 2
      ? isLeapYear(year)
        ? 29
        : 28
      : [4, 6, 9, 11].includes(month)
        ? 30
        : 31;

  if (!Number.isInteger(day) || day < 1 || day > daysInMonth) {
    return false;
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** Explicit alias emphasizing civil calendar validation (HT-BUG-003). */
export const isValidCivilDate = isValidIsoDate;

export function isValidDateRange(startIso: string, endIso: string): boolean {
  if (!isValidIsoDate(startIso) || !isValidIsoDate(endIso)) return false;
  return startIso <= endIso;
}

export function isFutureIsoDate(isoDate: string, referenceIsoDate = getTodayIsoDate()): boolean {
  if (!isValidIsoDate(isoDate) || !isValidIsoDate(referenceIsoDate)) return false;
  return isoDate > referenceIsoDate;
}

const TIME_24H_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidTime24h(hhmm: string): boolean {
  return TIME_24H_REGEX.test(hhmm);
}

export function timeToMinutes(hhmm: string): number {
  const match = hhmm.match(TIME_24H_REGEX);
  if (!match) return -1;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h * 60 + m;
}

export function minutesToTime24h(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function addMinutesToTime24h(hhmm: string, deltaMinutes: number): string {
  const mins = timeToMinutes(hhmm);
  if (mins < 0) return hhmm;
  return minutesToTime24h(mins + deltaMinutes);
}

export function toZonedInstantMs(
  isoDate: string,
  hhmm: string,
  timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone
): number | null {
  if (!isValidIsoDate(isoDate) || !isValidTime24h(hhmm)) {
    return null;
  }

  const [year, month, day] = isoDate.split('-').map(Number);
  const [hour, minute] = hhmm.split(':').map(Number);
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(new Date(utcGuess));

    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    const zonedHour = map.hour === '24' ? 0 : Number(map.hour);
    const zonedAsUtc = Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      zonedHour,
      Number(map.minute),
      Number(map.second),
      0
    );
    const offsetMs = zonedAsUtc - utcGuess;
    return utcGuess - offsetMs;
  } catch {
    return utcGuess;
  }
}

export function getContextualGreeting(timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone): string {
  try {
    const hourStr = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      hour12: false,
    }).format(new Date());
    const hour = Number(hourStr);
    if (hour >= 5 && hour < 12) return 'Bom dia';
    if (hour >= 12 && hour < 18) return 'Boa tarde';
    return 'Boa noite';
  } catch {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return 'Bom dia';
    if (hour >= 12 && hour < 18) return 'Boa tarde';
    return 'Boa noite';
  }
}

/**
 * Converte uma data civil (YYYY-MM-DD) ou timestamp ISO (com Z ou offset)
 * para a data civil (YYYY-MM-DD) no fuso horário da clínica.
 * Evita desvios de ±1 dia entre 21:00–23:59 (UTC-3) ao usar `.slice(0, 10)` sobre timestamps UTC.
 */
export function toCivilDateInTimezone(
  value?: string | null,
  timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone
): string | undefined {
  if (!value || typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return isValidIsoDate(trimmed) ? trimmed : undefined;
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed) && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      try {
        return new Intl.DateTimeFormat('en-CA', {
          timeZone: timezone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(parsed);
      } catch {
        return trimmed.slice(0, 10);
      }
    }
  }
  const prefix = trimmed.slice(0, 10);
  return isValidIsoDate(prefix) ? prefix : undefined;
}

