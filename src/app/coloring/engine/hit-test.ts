/** Which region (topmost) is drawn at a point, in template units; null = no region there. */
export type RegionAt = (x: number, y: number) => string | null;

export type TapResult =
  | { kind: 'region'; id: string }
  /** The finger covers more than one region: nothing is colored, the child is asked to zoom or aim. */
  | { kind: 'ambiguous'; candidates: string[] }
  | { kind: 'none' };

export interface TapTolerance {
  /** Radius (template units) that must lie inside one region for a tap to count: ~4 screen px. */
  inner: number;
  /** Radius searched when the tap lands on a line or a gap: ~12 screen px. */
  outer: number;
}

const RING = 8;

function ring(cx: number, cy: number, r: number): [number, number][] {
  const points: [number, number][] = [];
  for (let i = 0; i < RING; i++) {
    const a = (i / RING) * 2 * Math.PI;
    points.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return points;
}

/**
 * Decides what a tap colors. Accuracy first:
 *
 * - The tap colors a region only when the point *and* a small circle around it (the finger's
 *   uncertainty) lie in that one region. Near a border between two regions nothing is colored and the
 *   candidates are returned, so a neighbor is never colored by mistake. Zooming in shrinks the circle in
 *   template units, so precise taps become possible on small parts.
 * - A tap on a line or in a tiny gap (no region under the point) is tolerated only when exactly one
 *   region is within reach.
 */
export function resolveTap(regionAt: RegionAt, x: number, y: number, tolerance: TapTolerance): TapResult {
  const center = regionAt(x, y);
  if (center !== null) {
    const others = new Set<string>();
    for (const [px, py] of ring(x, y, tolerance.inner)) {
      const owner = regionAt(px, py);
      if (owner !== null && owner !== center) others.add(owner);
    }
    return others.size === 0 ? { kind: 'region', id: center } : { kind: 'ambiguous', candidates: [center, ...others] };
  }
  const near = new Set<string>();
  for (const r of [tolerance.inner, tolerance.outer]) {
    for (const [px, py] of ring(x, y, r)) {
      const owner = regionAt(px, py);
      if (owner !== null) near.add(owner);
    }
  }
  if (near.size === 0) return { kind: 'none' };
  if (near.size === 1) return { kind: 'region', id: [...near][0] };
  return { kind: 'ambiguous', candidates: [...near] };
}
