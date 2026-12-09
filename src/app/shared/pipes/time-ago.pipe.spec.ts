import { timeAgo } from './time-ago.pipe';

describe('timeAgo', () => {
  const now = Date.parse('2026-12-09T12:00:00.000Z');
  const ago = (ms: number) => timeAgo(new Date(now - ms).toISOString(), now);

  it('uses Arabic singular, dual and plural forms', () => {
    expect(ago(10_000)).toBe('الآن');
    expect(ago(60_000)).toBe('منذ دقيقة');
    expect(ago(2 * 60_000)).toBe('منذ دقيقتين');
    expect(ago(10 * 60_000)).toBe('منذ 10 دقائق');
    expect(ago(25 * 60_000)).toBe('منذ 25 دقيقة');
    expect(ago(3_600_000)).toBe('منذ ساعة');
    expect(ago(2 * 86_400_000)).toBe('منذ يومين');
  });
});
