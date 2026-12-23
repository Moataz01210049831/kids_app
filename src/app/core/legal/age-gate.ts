/**
 * Neutral age gate of the account holder: only the birth year is asked (empty field, no preset), the
 * server decides and never stores it. The app does not say which age passes.
 */

const ARABIC_INDIC = /[٠-٩۰-۹]/g;

/** Arabic keyboards type ٠-٩ (or ۰-۹): read them as 0-9. */
export function normalizeDigits(value: string): string {
  return value.replace(ARABIC_INDIC, (d) => String((d.charCodeAt(0) & 0xf) % 10));
}

/** The typed year as a number, or null when it is not a plausible 4-digit year. */
export function parseBirthYear(raw: string, now = new Date()): number | null {
  const text = normalizeDigits(raw.trim());
  if (!/^\d{4}$/.test(text)) return null;
  const year = Number(text);
  return year >= 1900 && year <= now.getFullYear() ? year : null;
}

/** Arabic validation message for the birth year field, or null when it is fine. */
export function birthYearError(raw: string, now = new Date()): string | null {
  if (!/^\d{4}$/.test(normalizeDigits(raw.trim()))) return 'اكتب السنة بأربعة أرقام، مثل 1990';
  return parseBirthYear(raw, now) === null ? 'تحقّق من سنة الميلاد' : null;
}
