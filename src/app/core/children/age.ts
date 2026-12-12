import type { AgeGroupId } from '../models';

/**
 * Date-of-birth helpers shared by the profile form and the store. The server validates again and is
 * the source of truth for the age.
 */
const PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
export const MIN_BIRTH_YEAR = 1900;

interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

function parse(value: string): CalendarDate | null {
  const match = PATTERN.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year, month, day };
}

/** Today on this device as 'YYYY-MM-DD' (local calendar). */
export function todayIso(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export type DateOfBirthProblem = 'required' | 'format' | 'too-old' | 'future';

export function dateOfBirthProblem(value: string, now = new Date()): DateOfBirthProblem | null {
  if (!value) return 'required';
  const date = parse(value);
  if (!date) return 'format';
  if (date.year < MIN_BIRTH_YEAR) return 'too-old';
  if (value > todayIso(now)) return 'future';
  return null;
}

/** Completed years on the device's current date; null for an invalid date. */
export function ageFromDateOfBirth(value: string, now = new Date()): number | null {
  const birth = parse(value);
  if (!birth) return null;
  let age = now.getFullYear() - birth.year;
  const month = now.getMonth() + 1;
  if (month < birth.month || (month === birth.month && now.getDate() < birth.day)) age -= 1;
  return Math.max(0, age);
}

/** The catalog's age groups, from an exact age (younger children count as 4–6). */
export function ageGroupForAge(age: number): AgeGroupId {
  if (age <= 6) return '4-6';
  if (age <= 9) return '7-9';
  if (age <= 12) return '10-12';
  return '13+';
}

/** "عمره 8 سنوات" style text with correct Arabic counting. */
export function formatAge(age: number): string {
  if (age === 0) return 'أقل من سنة';
  if (age === 1) return 'سنة واحدة';
  if (age === 2) return 'سنتان';
  if (age >= 3 && age <= 10) return `${age} سنوات`;
  return `${age} سنة`;
}
