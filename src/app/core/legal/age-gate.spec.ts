import { birthYearError, normalizeDigits, parseBirthYear } from './age-gate';

describe('age gate', () => {
  const now = new Date('2026-12-19T10:00:00Z');

  it('reads Arabic-Indic and Persian digits', () => {
    expect(normalizeDigits('١٩٨٥')).toBe('1985');
    expect(normalizeDigits('۱۹۹۰')).toBe('1990');
    expect(parseBirthYear(' ١٩٨٥ ', now)).toBe(1985);
  });

  it('only accepts a plausible 4-digit year (the server decides the age)', () => {
    expect(parseBirthYear('1990', now)).toBe(1990);
    expect(parseBirthYear('2026', now)).toBe(2026);
    expect(parseBirthYear('2027', now)).toBeNull();
    expect(parseBirthYear('1899', now)).toBeNull();
    expect(parseBirthYear('90', now)).toBeNull();
    expect(parseBirthYear('19a0', now)).toBeNull();
  });

  it('gives neutral messages (never which age passes)', () => {
    expect(birthYearError('1990', now)).toBeNull();
    // A child's year is a valid year: the form does not hint that it would be refused.
    expect(birthYearError('2018', now)).toBeNull();
    for (const value of ['', '199', '3000']) {
      expect(birthYearError(value, now) ?? '').not.toMatch(/18|بالغ|عمر/);
    }
  });
});
