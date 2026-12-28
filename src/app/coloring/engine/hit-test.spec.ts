import { type RegionAt, resolveTap } from './hit-test';

/** Two squares side by side (a: x 0-100, b: x 100-200), a thin strip c (x 300-306) and a gap after it. */
const regionAt: RegionAt = (x, y) => {
  if (y < 0 || y > 100) return null;
  if (x >= 0 && x < 100) return 'a';
  if (x >= 100 && x < 200) return 'b';
  if (x >= 300 && x < 306) return 'c';
  return null;
};
const tolerance = { inner: 4, outer: 12 };

describe('resolveTap', () => {
  it('colors the region when the finger is clearly inside it', () => {
    expect(resolveTap(regionAt, 50, 50, tolerance)).toEqual({ kind: 'region', id: 'a' });
    expect(resolveTap(regionAt, 150, 50, tolerance)).toEqual({ kind: 'region', id: 'b' });
  });

  it('never colors a neighbor when the tap is on the border between two regions', () => {
    const result = resolveTap(regionAt, 98, 50, tolerance);
    expect(result.kind).toBe('ambiguous');
    expect(result.kind === 'ambiguous' && [...result.candidates].sort()).toEqual(['a', 'b']);
    expect(resolveTap(regionAt, 102, 50, tolerance).kind).toBe('ambiguous');
  });

  it('zooming in (smaller tolerance in template units) makes border taps precise', () => {
    const zoomed = { inner: 4 / 6, outer: 12 / 6 };
    expect(resolveTap(regionAt, 98, 50, zoomed)).toEqual({ kind: 'region', id: 'a' });
  });

  it('tolerates a tap on a line or gap when only one region is within reach', () => {
    expect(resolveTap(regionAt, 309, 50, tolerance)).toEqual({ kind: 'region', id: 'c' });
  });

  it('is ambiguous on a gap between two regions, and does nothing far from any region', () => {
    const between: RegionAt = (x) => (x < 100 ? 'a' : x > 104 ? 'b' : null);
    expect(resolveTap(between, 102, 50, tolerance).kind).toBe('ambiguous');
    expect(resolveTap(regionAt, 250, 50, tolerance)).toEqual({ kind: 'none' });
  });

  it('a thin region can only be colored precisely (zoom)', () => {
    // Inside the 6-unit strip but the finger also covers the empty gap: still the only region near.
    expect(resolveTap(regionAt, 303, 50, tolerance)).toEqual({ kind: 'region', id: 'c' });
    // A thin strip glued to another region is ambiguous until zoomed.
    const glued: RegionAt = (x) => (x >= 0 && x < 6 ? 'thin' : x >= 6 && x < 100 ? 'big' : null);
    expect(resolveTap(glued, 3, 50, tolerance).kind).toBe('ambiguous');
    expect(resolveTap(glued, 3, 50, { inner: 0.5, outer: 1 })).toEqual({ kind: 'region', id: 'thin' });
  });
});
