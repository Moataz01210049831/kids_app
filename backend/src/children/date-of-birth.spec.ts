import { ageFromDateOfBirth, dateOfBirthProblem, parseCalendarDate } from './date-of-birth';

const at = (iso: string) => new Date(iso).getTime();

describe('date of birth', () => {
  it('parses real calendar dates only', () => {
    expect(parseCalendarDate('2020-02-29')).toEqual({ year: 2020, month: 2, day: 29 });
    for (const bad of ['2019-02-29', '2019-04-31', '2019-13-01', '2019-00-10', '2019-1-1', '20190101', '', 7, null]) {
      expect(parseCalendarDate(bad)).toBeNull();
    }
  });

  it('rejects future dates, allowing "today" in every time zone', () => {
    const now = at('2026-12-12T20:00:00Z'); // already 13 December in UTC+14
    expect(dateOfBirthProblem('2026-12-12', now)).toBeNull();
    expect(dateOfBirthProblem('2026-12-13', now)).toBeNull();
    expect(dateOfBirthProblem('2026-12-14', now)).toBe('future');
    expect(dateOfBirthProblem('2027-01-01', now)).toBe('future');
  });

  it('does not enforce an age policy, only a sanity bound on the year', () => {
    const now = at('2026-06-01T00:00:00Z');
    expect(dateOfBirthProblem('2026-05-31', now)).toBeNull();
    expect(dateOfBirthProblem('1990-01-01', now)).toBeNull();
    expect(dateOfBirthProblem('1899-12-31', now)).toBe('too_old');
    expect(dateOfBirthProblem('2019-02-30', now)).toBe('format');
  });

  it('computes completed years', () => {
    const now = at('2026-03-14T10:00:00Z');
    expect(ageFromDateOfBirth('2018-03-14', now)).toBe(8);
    expect(ageFromDateOfBirth('2018-03-15', now)).toBe(7);
    expect(ageFromDateOfBirth('2018-02-28', now)).toBe(8);
    expect(ageFromDateOfBirth('2026-03-14', now)).toBe(0);
    expect(ageFromDateOfBirth('2026-03-15', now)).toBe(0);
    // Born on 29 February: a year older on 1 March in non-leap years.
    expect(ageFromDateOfBirth('2020-02-29', at('2025-02-28T12:00:00Z'))).toBe(4);
    expect(ageFromDateOfBirth('2020-02-29', at('2025-03-01T12:00:00Z'))).toBe(5);
  });
});
