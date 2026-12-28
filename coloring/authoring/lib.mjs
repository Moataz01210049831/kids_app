// Authoring helpers for coloring templates: every shape becomes one absolute-command <path>.
export const f = (n) => String(Math.round(n * 10) / 10);
const rad = (d) => (d * Math.PI) / 180;
export const pt = (cx, cy, r, deg) => [cx + r * Math.cos(rad(deg)), cy + r * Math.sin(rad(deg))];

export function circle(cx, cy, r) {
  return `M${f(cx - r)},${f(cy)} A${f(r)},${f(r)} 0 1 0 ${f(cx + r)},${f(cy)} A${f(r)},${f(r)} 0 1 0 ${f(cx - r)},${f(cy)} Z`;
}
export function ellipse(cx, cy, rx, ry, rot = 0) {
  const c = Math.cos(rad(rot)),
    s = Math.sin(rad(rot));
  const a = [cx - rx * c, cy - rx * s],
    b = [cx + rx * c, cy + rx * s];
  return `M${f(a[0])},${f(a[1])} A${f(rx)},${f(ry)} ${f(rot)} 1 0 ${f(b[0])},${f(b[1])} A${f(rx)},${f(ry)} ${f(rot)} 1 0 ${f(a[0])},${f(a[1])} Z`;
}
/** Smooth closed curve through points (Catmull-Rom → cubic Bézier). */
export function blob(points, t = 1) {
  const n = points.length;
  const P = (i) => points[(i + n) % n];
  let d = `M${f(P(0)[0])},${f(P(0)[1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = P(i - 1),
      p1 = P(i),
      p2 = P(i + 1),
      p3 = P(i + 2);
    const c1 = [p1[0] + ((p2[0] - p0[0]) / 6) * t, p1[1] + ((p2[1] - p0[1]) / 6) * t];
    const c2 = [p2[0] - ((p3[0] - p1[0]) / 6) * t, p2[1] - ((p3[1] - p1[1]) / 6) * t];
    d += ` C${f(c1[0])},${f(c1[1])} ${f(c2[0])},${f(c2[1])} ${f(p2[0])},${f(p2[1])}`;
  }
  return d + ' Z';
}
/** Smooth open curve through points (for detail lines). */
export function curve(points, t = 1) {
  const n = points.length;
  const P = (i) => points[Math.max(0, Math.min(n - 1, i))];
  let d = `M${f(P(0)[0])},${f(P(0)[1])}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = P(i - 1),
      p1 = P(i),
      p2 = P(i + 1),
      p3 = P(i + 2);
    const c1 = [p1[0] + ((p2[0] - p0[0]) / 6) * t, p1[1] + ((p2[1] - p0[1]) / 6) * t];
    const c2 = [p2[0] - ((p3[0] - p1[0]) / 6) * t, p2[1] - ((p3[1] - p1[1]) / 6) * t];
    d += ` C${f(c1[0])},${f(c1[1])} ${f(c2[0])},${f(c2[1])} ${f(p2[0])},${f(p2[1])}`;
  }
  return d;
}
/** Chubby cartoon star. */
export function star(cx, cy, R, r, rot = 0, n = 5) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    pts.push(pt(cx, cy, R, rot - 90 + (i * 360) / n));
    pts.push(pt(cx, cy, r, rot - 90 + ((i + 0.5) * 360) / n));
  }
  return poly(pts);
}
/** Puffy round shape (tree crowns, bushes, clouds): bumps around an ellipse. */
export function puff(cx, cy, rx, ry, bumps = 8, depth = 0.16, phase = 0) {
  const pts = [];
  for (let i = 0; i < bumps * 2; i++) {
    const a = ((phase + (i * 360) / (bumps * 2)) * Math.PI) / 180;
    const k = i % 2 === 0 ? 1 : 1 - depth;
    pts.push([cx + rx * k * Math.cos(a), cy + ry * k * Math.sin(a)]);
  }
  return blob(pts, 1.15);
}
/** Flat-bottomed cloud. */
export function cloud(cx, cy, w, h) {
  const x0 = cx - w / 2,
    x1 = cx + w / 2,
    by = cy + h / 2;
  return `M${f(x0 + h * 0.35)},${f(by)} C${f(x0 - h * 0.1)},${f(by)} ${f(x0 - h * 0.05)},${f(by - h * 0.62)} ${f(x0 + w * 0.17)},${f(by - h * 0.6)} C${f(x0 + w * 0.17)},${f(by - h * 1.12)} ${f(x0 + w * 0.47)},${f(by - h * 1.18)} ${f(x0 + w * 0.52)},${f(by - h * 0.86)} C${f(x0 + w * 0.6)},${f(by - h * 1.2)} ${f(x0 + w * 0.93)},${f(by - h * 1.08)} ${f(x0 + w * 0.86)},${f(by - h * 0.58)} C${f(x1 + h * 0.12)},${f(by - h * 0.56)} ${f(x1 + h * 0.1)},${f(by)} ${f(x1 - h * 0.35)},${f(by)} Z`;
}
/** Ribbon along a centerline with per-point half widths, rounded tip (seaweed, tentacles, tails). */
export function ribbon(center, widths) {
  const left = [],
    right = [];
  for (let i = 0; i < center.length; i++) {
    const a = center[Math.max(0, i - 1)],
      b = center[Math.min(center.length - 1, i + 1)];
    let nx = -(b[1] - a[1]),
      ny = b[0] - a[0];
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;
    left.push([center[i][0] + nx * widths[i], center[i][1] + ny * widths[i]]);
    right.push([center[i][0] - nx * widths[i], center[i][1] - ny * widths[i]]);
  }
  return blob([...left, center[center.length - 1], ...right.reverse()], 0.9);
}
/** Mirror a path horizontally around x = axis (absolute M L C Q A Z only). */
export function mirror(d, axis = 400) {
  const tokens = d.match(/[MLCQAZ]|-?\d*\.?\d+(?:e-?\d+)?/g);
  let out = '',
    cmd = '',
    idx = 0;
  for (const tk of tokens) {
    if (/[MLCQAZ]/.test(tk)) {
      cmd = tk;
      idx = 0;
      out += ` ${tk}`;
      continue;
    }
    let v = Number(tk);
    if (cmd === 'A') {
      const k = idx % 7;
      if (k === 2) v = -v;
      else if (k === 4) v = 1 - v;
      else if (k === 5) v = 2 * axis - v;
    } else if (idx % 2 === 0) v = 2 * axis - v;
    out += (idx === 0 ? '' : ',') + f(v);
    idx++;
  }
  return out
    .trim()
    .replace(/ ([MLCQAZ]) ?/g, ' $1')
    .replace(/,(?=[MLCQAZ])/g, ' ');
}
export const rect = (x, y, w, h) =>
  `M${f(x)},${f(y)} L${f(x + w)},${f(y)} L${f(x + w)},${f(y + h)} L${f(x)},${f(y + h)} Z`;
export const poly = (pts) => 'M' + pts.map((p) => `${f(p[0])},${f(p[1])}`).join(' L') + ' Z';

export class Template {
  constructor(meta) {
    this.meta = meta;
    this.regions = [];
    this.highlights = [];
    this.details = [];
    this.ids = new Set();
  }
  r(id, d, color) {
    if (this.ids.has(id)) throw new Error(`duplicate region ${id}`);
    this.ids.add(id);
    this.regions.push({ id: `r-${id}`, d, color });
    return this;
  }
  h(d) {
    this.highlights.push(d);
    return this;
  }
  d(d) {
    this.details.push(d);
    return this;
  }
  svg() {
    const m = this.meta;
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const lines = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000" data-id="${m.id}" data-version="1" data-category="${m.category}" data-difficulty="${m.difficulty}" data-title-ar="${esc(m.titleAr)}" data-title-en="${esc(m.titleEn)}">`,
      `  <g id="regions" fill="#ffffff" stroke="#2b2238" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">`,
      ...this.regions.map((r) => `    <path id="${r.id}" data-suggested="${r.color}" d="${r.d}"/>`),
      `  </g>`,
      `  <g id="highlights" fill="#ffffff" stroke="none">`,
      ...this.highlights.map((d) => `    <path d="${d}"/>`),
      `  </g>`,
      `  <g id="details" fill="none" stroke="#2b2238" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round">`,
      ...this.details.map((d) => `    <path d="${d}"/>`),
      `  </g>`,
      `</svg>`,
    ];
    return lines.join('\n') + '\n';
  }
}

/** Catmull-Rom segments of a closed curve, to share exact edges between neighbouring regions. */
export function segments(points, t = 1) {
  const n = points.length;
  const P = (i) => points[(i + n) % n];
  const out = [];
  for (let i = 0; i < n; i++) {
    const p0 = P(i - 1),
      p1 = P(i),
      p2 = P(i + 1),
      p3 = P(i + 2);
    const c1 = [p1[0] + ((p2[0] - p0[0]) / 6) * t, p1[1] + ((p2[1] - p0[1]) / 6) * t];
    const c2 = [p2[0] - ((p3[0] - p1[0]) / 6) * t, p2[1] - ((p3[1] - p1[1]) / 6) * t];
    out.push(`C${f(c1[0])},${f(c1[1])} ${f(c2[0])},${f(c2[1])} ${f(p2[0])},${f(p2[1])}`);
  }
  return out;
}
/** Region made of the closed curve's segments from point i to point j, closed with `back` (path text). */
export function part(points, i, j, back, t = 1) {
  const s = segments(points, t);
  const n = points.length;
  let d = `M${f(points[i][0])},${f(points[i][1])}`;
  for (let k = i; k !== j; k = (k + 1) % n) d += ' ' + s[k];
  return d + ' ' + back + ' Z';
}
/** Smooth "through" points as path text continuing from the current point. */
export function through(from, points, t = 1) {
  return curve([from, ...points], t).replace(/^M[^ ]+ /, '');
}

/** Rotate (and translate) a path made of absolute M L C Q A Z commands. */
export function rotate(d, cx, cy, deg, dx = 0, dy = 0) {
  const c = Math.cos((deg * Math.PI) / 180),
    s = Math.sin((deg * Math.PI) / 180);
  const tokens = d.match(/[MLCQAZ]|-?\d*\.?\d+(?:e-?\d+)?/g);
  let out = '',
    cmd = '',
    idx = 0,
    buf = [];
  const flush = (pair) => {
    const x = pair[0] - cx,
      y = pair[1] - cy;
    return [f(cx + x * c - y * s + dx), f(cy + x * s + y * c + dy)];
  };
  for (const tk of tokens) {
    if (/[MLCQAZ]/.test(tk)) {
      cmd = tk;
      idx = 0;
      out += ` ${tk}`;
      continue;
    }
    const v = Number(tk);
    if (cmd === 'A') {
      const k = idx % 7;
      if (k < 2 || k === 3 || k === 4) out += (k === 0 ? '' : ',') + (k === 2 ? f(v + deg) : f(v));
      else if (k === 2) out += ',' + f(v + deg);
      else if (k === 5) buf = [v];
      else {
        const [x, y] = flush([buf[0], v]);
        out += `,${x},${y}`;
      }
    } else if (idx % 2 === 0) buf = [v];
    else {
      const [x, y] = flush([buf[0], v]);
      out += (idx === 1 ? '' : ',') + `${x},${y}`;
    }
    idx++;
  }
  return out
    .trim()
    .replace(/ ([MLCQAZ]) ?/g, ' $1')
    .replace(/^([MLCQAZ]) /, '$1');
}

/** Cloud-like bumps: arcs between valley points (smoke, bushes, tree crowns). */
export function bumps(cx, cy, rx, ry, n = 7, depth = 0.22, phase = 0, bulge = 0.62) {
  const v = [];
  for (let i = 0; i < n; i++) {
    const a = ((phase + ((i + 0.5) * 360) / n) * Math.PI) / 180;
    v.push([cx + rx * (1 - depth) * Math.cos(a), cy + ry * (1 - depth) * Math.sin(a)]);
  }
  let d = `M${f(v[0][0])},${f(v[0][1])}`;
  for (let i = 1; i <= n; i++) {
    const a = v[i - 1],
      b = v[i % n];
    const r = Math.hypot(b[0] - a[0], b[1] - a[1]) * bulge;
    d += ` A${f(r)},${f(r)} 0 0 1 ${f(b[0])},${f(b[1])}`;
  }
  return d + ' Z';
}
