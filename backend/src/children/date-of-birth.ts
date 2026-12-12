/**
 * Dates of birth are calendar dates ('YYYY-MM-DD'), stored as text so no time zone can shift them.
 * The age is always computed, never stored.
 */
const PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Sanity bound only (no age policy): rejects typos such as year 0201. */
export const MIN_BIRTH_YEAR = 1900;
/** The latest time zone (UTC+14): a date is "in the future" only once it is in the future everywhere. */
const LATEST_ZONE_OFFSET_MS = 14 * 3600 * 1000;

export interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

export function parseCalendarDate(value: unknown): CalendarDate | null {
  if (typeof value !== 'string') return null;
  const match = PATTERN.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  // Round trip rejects 2023-02-30, 2023-13-01, 2023-00-10 ...
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year, month, day };
}

function toUtcCalendarDate(instant: number): CalendarDate {
  const d = new Date(instant);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

function compare(a: CalendarDate, b: CalendarDate): number {
  return a.year - b.year || a.month - b.month || a.day - b.day;
}

export type DateOfBirthProblem = 'format' | 'too_old' | 'future';

/** null when valid. */
export function dateOfBirthProblem(value: unknown, now = Date.now()): DateOfBirthProblem | null {
  const date = parseCalendarDate(value);
  if (!date) return 'format';
  if (date.year < MIN_BIRTH_YEAR) return 'too_old';
  if (compare(date, toUtcCalendarDate(now + LATEST_ZONE_OFFSET_MS)) > 0) return 'future';
  return null;
}

/** Completed years on the current UTC date (0 for a baby, never negative). */
export function ageFromDateOfBirth(value: string, now = Date.now()): number {
  const birth = parseCalendarDate(value);
  if (!birth) throw new Error('Invalid date of birth');
  const today = toUtcCalendarDate(now);
  let age = today.year - birth.year;
  if (today.month < birth.month || (today.month === birth.month && today.day < birth.day)) age -= 1;
  return Math.max(0, age);
}
