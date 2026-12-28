import { SvgRejected } from './svg-error';

/**
 * Normalized path commands: absolute M, L, C, Q, A and Z only (H/V become L, S/T become C/Q with the
 * reflected control point, relative commands become absolute). Numbers are rounded to 0.1.
 */
export type Segment =
  | { c: 'M' | 'L'; v: [x: number, y: number] }
  | { c: 'C'; v: [x1: number, y1: number, x2: number, y2: number, x: number, y: number] }
  | { c: 'Q'; v: [x1: number, y1: number, x: number, y: number] }
  | { c: 'A'; v: [rx: number, ry: number, rotation: number, large: 0 | 1, sweep: 0 | 1, x: number, y: number] }
  | { c: 'Z'; v: [] };

const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
const SEPARATORS = /^[\s,]*/;

export const round = (n: number): number => {
  const r = Math.round(n * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
};

/** Parses an SVG path `d` attribute strictly; anything outside the path grammar is refused. */
export function parsePathData(d: string, maxSegments: number): Segment[] {
  const out: Segment[] = [];
  let pos = 0;
  let x = 0,
    y = 0,
    startX = 0,
    startY = 0;
  // Last control point, for S and T reflections.
  let lastC: [number, number] | null = null;
  let lastQ: [number, number] | null = null;
  let command = '';

  const skip = () => {
    pos += SEPARATORS.exec(d.slice(pos))![0].length;
  };
  const number = (): number => {
    skip();
    const match = NUMBER.exec(d.slice(pos));
    if (!match) throw new SvgRejected('invalid_path', 'Invalid number in path data');
    pos += match[0].length;
    const value = Number(match[0]);
    if (!Number.isFinite(value) || Math.abs(value) > 1e6) throw new SvgRejected('invalid_path', 'Number out of range');
    return value;
  };
  const flag = (): 0 | 1 => {
    skip();
    const ch = d[pos];
    if (ch !== '0' && ch !== '1') throw new SvgRejected('invalid_path', 'Invalid arc flag');
    pos++;
    return ch === '1' ? 1 : 0;
  };
  const push = (segment: Segment) => {
    if (out.length >= maxSegments) throw new SvgRejected('too_complex', `More than ${maxSegments} path commands`);
    out.push(segment);
  };

  skip();
  while (pos < d.length) {
    const ch = d[pos];
    if (/[MmLlHhVvCcSsQqTtAaZz]/.test(ch)) {
      command = ch;
      pos++;
    } else if (!command || command === 'Z' || command === 'z') {
      throw new SvgRejected('invalid_path', 'Path data must start with a command');
    }
    if (out.length === 0 && command !== 'M' && command !== 'm') {
      throw new SvgRejected('invalid_path', 'Path data must start with M');
    }
    const upper = command.toUpperCase();
    const relative = command !== upper;
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;

    switch (upper) {
      case 'Z':
        push({ c: 'Z', v: [] });
        x = startX;
        y = startY;
        lastC = lastQ = null;
        break;
      case 'M': {
        x = ox + number();
        y = oy + number();
        startX = x;
        startY = y;
        push({ c: 'M', v: [round(x), round(y)] });
        // Extra coordinate pairs after M are implicit L commands.
        command = relative ? 'l' : 'L';
        lastC = lastQ = null;
        break;
      }
      case 'L':
        x = ox + number();
        y = oy + number();
        push({ c: 'L', v: [round(x), round(y)] });
        lastC = lastQ = null;
        break;
      case 'H':
        x = ox + number();
        push({ c: 'L', v: [round(x), round(y)] });
        lastC = lastQ = null;
        break;
      case 'V':
        y = oy + number();
        push({ c: 'L', v: [round(x), round(y)] });
        lastC = lastQ = null;
        break;
      case 'C': {
        const x1 = ox + number(),
          y1 = oy + number(),
          x2 = ox + number(),
          y2 = oy + number();
        x = ox + number();
        y = oy + number();
        push({ c: 'C', v: [round(x1), round(y1), round(x2), round(y2), round(x), round(y)] });
        lastC = [x2, y2];
        lastQ = null;
        break;
      }
      case 'S': {
        const [x1, y1]: [number, number] = lastC ? [2 * x - lastC[0], 2 * y - lastC[1]] : [x, y];
        const x2 = ox + number(),
          y2 = oy + number();
        x = ox + number();
        y = oy + number();
        push({ c: 'C', v: [round(x1), round(y1), round(x2), round(y2), round(x), round(y)] });
        lastC = [x2, y2];
        lastQ = null;
        break;
      }
      case 'Q': {
        const x1 = ox + number(),
          y1 = oy + number();
        x = ox + number();
        y = oy + number();
        push({ c: 'Q', v: [round(x1), round(y1), round(x), round(y)] });
        lastQ = [x1, y1];
        lastC = null;
        break;
      }
      case 'T': {
        const prevQ: [number, number] | null = lastQ;
        const x1: number = prevQ ? 2 * x - prevQ[0] : x;
        const y1: number = prevQ ? 2 * y - prevQ[1] : y;
        x = ox + number();
        y = oy + number();
        push({ c: 'Q', v: [round(x1), round(y1), round(x), round(y)] });
        lastQ = [x1, y1];
        lastC = null;
        break;
      }
      case 'A': {
        const rx = Math.abs(number()),
          ry = Math.abs(number()),
          rotation = number(),
          large = flag(),
          sweep = flag();
        x = ox + number();
        y = oy + number();
        // Zero radii draw a straight line (SVG spec).
        if (round(rx) === 0 || round(ry) === 0) push({ c: 'L', v: [round(x), round(y)] });
        else push({ c: 'A', v: [round(rx), round(ry), round(rotation % 360), large, sweep, round(x), round(y)] });
        lastC = lastQ = null;
        break;
      }
    }
    if (ARGS[upper] === 0) {
      skip();
      continue;
    }
    // After the arguments: either a new command, more arguments for the same command, or the end.
    skip();
  }
  if (!out.length) throw new SvgRejected('invalid_path', 'Empty path data');
  return out;
}

/** Path text in the normalized form the app accepts (and validates again). */
export function serializePath(segments: readonly Segment[]): string {
  return segments
    .map((s) => {
      switch (s.c) {
        case 'Z':
          return 'Z';
        case 'A':
          return `A${s.v[0]},${s.v[1]} ${s.v[2]} ${s.v[3]} ${s.v[4]} ${s.v[5]},${s.v[6]}`;
        default: {
          const pairs: string[] = [];
          for (let i = 0; i < s.v.length; i += 2) pairs.push(`${s.v[i]},${s.v[i + 1]}`);
          return s.c + pairs.join(' ');
        }
      }
    })
    .join(' ');
}

/** Every subpath ends with Z (a region must be a closed shape). */
export function isClosed(segments: readonly Segment[]): boolean {
  for (let i = 0; i < segments.length; i++) {
    if (segments[i].c === 'M' && i > 0 && segments[i - 1].c !== 'Z') return false;
  }
  return segments[segments.length - 1].c === 'Z';
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Bounding box of the drawn shape (curves and arcs sampled, which is precise enough for checks). */
export function pathBounds(segments: readonly Segment[]): Bounds {
  const b: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const add = (px: number, py: number) => {
    b.minX = Math.min(b.minX, px);
    b.minY = Math.min(b.minY, py);
    b.maxX = Math.max(b.maxX, px);
    b.maxY = Math.max(b.maxY, py);
  };
  let x = 0,
    y = 0,
    sx = 0,
    sy = 0;
  const STEPS = 12;
  for (const s of segments) {
    switch (s.c) {
      case 'M':
        [x, y] = s.v;
        sx = x;
        sy = y;
        add(x, y);
        break;
      case 'L':
        [x, y] = s.v;
        add(x, y);
        break;
      case 'C': {
        const [x1, y1, x2, y2, ex, ey] = s.v;
        for (let i = 1; i <= STEPS; i++) {
          const t = i / STEPS,
            u = 1 - t;
          add(
            u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * ex,
            u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ey,
          );
        }
        [x, y] = [ex, ey];
        break;
      }
      case 'Q': {
        const [x1, y1, ex, ey] = s.v;
        for (let i = 1; i <= STEPS; i++) {
          const t = i / STEPS,
            u = 1 - t;
          add(u * u * x + 2 * u * t * x1 + t * t * ex, u * u * y + 2 * u * t * y1 + t * t * ey);
        }
        [x, y] = [ex, ey];
        break;
      }
      case 'A': {
        for (const [px, py] of arcPoints(x, y, s.v, 24)) add(px, py);
        [x, y] = [s.v[5], s.v[6]];
        break;
      }
      case 'Z':
        [x, y] = [sx, sy];
        break;
    }
  }
  return b;
}

/** Points along an elliptical arc (SVG spec, appendix F.6: endpoint to center parameterization). */
export function arcPoints(
  x1: number,
  y1: number,
  [rxIn, ryIn, rotation, large, sweep, x2, y2]: [number, number, number, 0 | 1, 0 | 1, number, number],
  steps: number,
): [number, number][] {
  const phi = (rotation * Math.PI) / 180;
  const cos = Math.cos(phi),
    sin = Math.sin(phi);
  const dx = (x1 - x2) / 2,
    dy = (y1 - y2) / 2;
  const xp = cos * dx + sin * dy,
    yp = -sin * dx + cos * dy;
  let rx = rxIn,
    ry = ryIn;
  const lambda = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  const den = rx * rx * yp * yp + ry * ry * xp * xp;
  const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, den === 0 ? 0 : num / den));
  const cxp = (coef * rx * yp) / ry,
    cyp = (-coef * ry * xp) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const theta = angle(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let delta = angle((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  const points: [number, number][] = [];
  for (let i = 1; i <= steps; i++) {
    const t = theta + (delta * i) / steps;
    points.push([
      cx + rx * cos * Math.cos(t) - ry * sin * Math.sin(t),
      cy + rx * sin * Math.cos(t) + ry * cos * Math.sin(t),
    ]);
  }
  return points;
}
