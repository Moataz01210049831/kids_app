import { createHash } from 'node:crypto';

import { type Bounds, isClosed, parsePathData, pathBounds, round, type Segment, serializePath } from './path-data';
import { SvgRejected } from './svg-error';
import { parseSvgDocument, type SvgElement } from './svg-tokenizer';

export const COLORING_MODEL_SCHEMA = 1;
export const SVG_MAX_BYTES = 300 * 1024;
export const MAX_REGIONS = 150;
export const MAX_PATH_SEGMENTS = 20_000;
/** Regions whose bounding box is narrower than this (template units) are hard to tap without zoom. */
export const SMALL_REGION_UNITS = 30;

export const COLORING_CATEGORIES = ['animals', 'space', 'nature', 'vehicles', 'fantasy', 'underwater'] as const;
export type ColoringCategory = (typeof COLORING_CATEGORIES)[number];
export const COLORING_DIFFICULTIES = ['easy', 'medium', 'advanced'] as const;
export type ColoringDifficulty = (typeof COLORING_DIFFICULTIES)[number];
/** Expected number of regions per difficulty (a mismatch is only a warning). */
export const DIFFICULTY_REGIONS: Record<ColoringDifficulty, [number, number]> = {
  easy: [8, 20],
  medium: [20, 50],
  advanced: [50, 120],
};

/** What the app downloads and renders. Built only from validated, normalized data. */
export interface ColoringModelBody {
  schema: typeof COLORING_MODEL_SCHEMA;
  viewBox: [number, number, number, number];
  regions: { id: string; d: string; suggested?: string }[];
  highlights: string[];
  details: string[];
  style: { stroke: string; regionWidth: number; detailWidth: number; highlight: string };
}
export interface ColoringModel extends ColoringModelBody {
  slug: string;
  version: number;
}

/** Defaults the operator may rely on when uploading (read from data-* attributes of the root). */
export interface TemplateHints {
  slug?: string;
  titleAr?: string;
  titleEn?: string;
  category?: string;
  difficulty?: string;
}

export interface ConversionResult {
  body: ColoringModelBody;
  hints: TemplateHints;
  regionCount: number;
  warnings: string[];
  smallRegions: string[];
}

const COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const REGION_ID = /^r-[a-z0-9][a-z0-9-]{0,47}$/;
const SAFE_TEXT = /^[^\p{Cc}\u202A-\u202E\u2066-\u2069<>]*$/u;
const ELEMENTS = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'polygon']);
const PRESENTATION = new Set(['fill', 'stroke', 'stroke-width', 'stroke-linejoin', 'stroke-linecap']);
const SHAPE_ATTRS: Record<string, Set<string>> = {
  path: new Set(['d']),
  circle: new Set(['cx', 'cy', 'r']),
  ellipse: new Set(['cx', 'cy', 'rx', 'ry']),
  rect: new Set(['x', 'y', 'width', 'height', 'rx', 'ry']),
  polygon: new Set(['points']),
};
const GROUPS = ['regions', 'highlights', 'details'] as const;

/**
 * Validates an operator-supplied SVG template against a strict allowlist and converts it to the region
 * model the app renders. The original file is never shown to anyone: only this model (and a preview
 * rendered from it) leave the server. Throws SvgRejected with a stable code on the first problem.
 */
export function convertTemplate(file: Buffer): ConversionResult {
  if (file.length === 0) throw new SvgRejected('empty_file', 'The file is empty');
  if (file.length > SVG_MAX_BYTES) throw new SvgRejected('file_too_large', `Larger than ${SVG_MAX_BYTES} bytes`);
  let source: string;
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(file);
  } catch {
    throw new SvgRejected('invalid_encoding', 'The file is not valid UTF-8');
  }
  if (source.includes('\u0000')) throw new SvgRejected('invalid_encoding', 'NUL characters are not allowed');

  const root = parseSvgDocument(source);
  checkElements(root, true);
  if (root.name !== 'svg') throw new SvgRejected('invalid_structure', 'The root element must be <svg>');

  const viewBox = parseViewBox(root.attrs.get('viewBox'));
  const [vx, vy, vw, vh] = viewBox;
  // Shapes may run past the edges (hills, sky) and are clipped there; this only bounds the numbers.
  const margin = Math.max(vw, vh) * 0.25;
  const area: Bounds = { minX: vx - margin, minY: vy - margin, maxX: vx + vw + margin, maxY: vy + vh + margin };

  const groups = new Map<string, SvgElement>();
  for (const child of root.children) {
    const id = child.attrs.get('id') ?? '';
    if (child.name !== 'g' || !(GROUPS as readonly string[]).includes(id)) {
      throw new SvgRejected(
        'invalid_structure',
        'The root may only contain <g id="regions">, <g id="highlights"> and <g id="details">',
      );
    }
    if (groups.has(id)) throw new SvgRejected('invalid_structure', `Group #${id} appears twice`);
    groups.set(id, child);
  }
  const regionsGroup = groups.get('regions');
  if (!regionsGroup || regionsGroup.children.length === 0) {
    throw new SvgRejected('no_regions', 'The template needs a <g id="regions"> with at least one shape');
  }

  let segmentBudget = MAX_PATH_SEGMENTS;
  const toPath = (element: SvgElement, label: string): Segment[] => {
    if (element.name === 'g') throw new SvgRejected('invalid_structure', `Nested groups are not allowed (${label})`);
    const segments = shapeToSegments(element, segmentBudget, label);
    segmentBudget -= segments.length;
    const b = pathBounds(segments);
    if (b.minX < area.minX || b.minY < area.minY || b.maxX > area.maxX || b.maxY > area.maxY) {
      throw new SvgRejected('out_of_bounds', `${label} goes outside the viewBox`);
    }
    return segments;
  };

  if (regionsGroup.children.length > MAX_REGIONS) {
    throw new SvgRejected('too_many_regions', `More than ${MAX_REGIONS} regions`);
  }
  const ids = new Set<string>();
  const smallRegions: string[] = [];
  const regions = regionsGroup.children.map((element, index) => {
    if (element.name === 'g') throw new SvgRejected('invalid_structure', 'Nested groups are not allowed');
    const id = element.attrs.get('id') ?? '';
    if (!REGION_ID.test(id)) {
      throw new SvgRejected('invalid_region_id', `Region #${index + 1} needs an id like r-name (a-z, 0-9, -)`);
    }
    if (ids.has(id)) throw new SvgRejected('duplicate_region_id', `Region id ${id} is used twice`);
    ids.add(id);
    const segments = toPath(element, id);
    if (!isClosed(segments)) throw new SvgRejected('open_region', `Region ${id} is not closed (every shape needs Z)`);
    const b = pathBounds(segments);
    if (Math.min(b.maxX - b.minX, b.maxY - b.minY) < SMALL_REGION_UNITS) smallRegions.push(id);
    const suggested = element.attrs.get('data-suggested');
    if (suggested !== undefined && !COLOR.test(suggested)) {
      throw new SvgRejected('invalid_color', `data-suggested of ${id} must be #rgb or #rrggbb`);
    }
    return { id, d: serializePath(segments), ...(suggested ? { suggested: expandColor(suggested) } : {}) };
  });
  const highlights = (groups.get('highlights')?.children ?? []).map((e, i) =>
    serializePath(toPath(e, `highlight #${i + 1}`)),
  );
  const details = (groups.get('details')?.children ?? []).map((e, i) => serializePath(toPath(e, `detail #${i + 1}`)));

  const regionStyle = regionsGroup.attrs;
  const style = {
    stroke: expandColor(colorOr(regionStyle.get('stroke'), '#2b2238')),
    regionWidth: widthOr(regionStyle.get('stroke-width'), 5),
    detailWidth: widthOr(groups.get('details')?.attrs.get('stroke-width'), 3.5),
    highlight: expandColor(colorOr(groups.get('highlights')?.attrs.get('fill'), '#ffffff')),
  };

  const hints: TemplateHints = {
    slug: root.attrs.get('data-id'),
    titleAr: root.attrs.get('data-title-ar'),
    titleEn: root.attrs.get('data-title-en'),
    category: root.attrs.get('data-category'),
    difficulty: root.attrs.get('data-difficulty'),
  };
  const warnings: string[] = [];
  if (smallRegions.length) {
    warnings.push(`small_regions: ${smallRegions.length} region(s) narrower than ${SMALL_REGION_UNITS} units`);
  }
  return {
    body: { schema: COLORING_MODEL_SCHEMA, viewBox, regions, highlights, details, style },
    hints,
    regionCount: regions.length,
    warnings,
    smallRegions,
  };
}

/** Warning when the region count does not fit the declared difficulty. */
export function difficultyWarning(difficulty: ColoringDifficulty, regionCount: number): string | null {
  const [min, max] = DIFFICULTY_REGIONS[difficulty];
  return regionCount < min || regionCount > max
    ? `difficulty_mismatch: ${regionCount} regions (${difficulty} expects ${min}-${max})`
    : null;
}

/** The exact bytes served to the app, and their sha256. Key order is fixed, so the hash is stable. */
export function serializeModel(
  body: ColoringModelBody,
  slug: string,
  version: number,
): { json: Buffer; sha256: string } {
  const model: ColoringModel = {
    schema: body.schema,
    slug,
    version,
    viewBox: body.viewBox,
    regions: body.regions.map((r) =>
      r.suggested ? { id: r.id, d: r.d, suggested: r.suggested } : { id: r.id, d: r.d },
    ),
    highlights: body.highlights,
    details: body.details,
    style: {
      stroke: body.style.stroke,
      regionWidth: body.style.regionWidth,
      detailWidth: body.style.detailWidth,
      highlight: body.style.highlight,
    },
  };
  const json = Buffer.from(JSON.stringify(model), 'utf8');
  return { json, sha256: createHash('sha256').update(json).digest('hex') };
}

// ---------- helpers ----------

/** Allowlist of elements and attributes, applied to the whole tree before anything else. */
function checkElements(element: SvgElement, isRoot: boolean): void {
  if (!ELEMENTS.has(element.name)) {
    throw new SvgRejected('element_not_allowed', `<${element.name}> is not allowed`);
  }
  for (const [name, value] of element.attrs) {
    if (/url\s*\(|javascript:|data:|expression\s*\(/i.test(value)) {
      throw new SvgRejected('attribute_not_allowed', `${name} on <${element.name}> contains a reference`);
    }
    if (name === 'xmlns') {
      if (!isRoot || value !== 'http://www.w3.org/2000/svg') {
        throw new SvgRejected('attribute_not_allowed', 'xmlns must be the SVG namespace, on <svg> only');
      }
      continue;
    }
    if (name === 'id') {
      if (!/^[A-Za-z][\w-]{0,49}$/.test(value)) throw new SvgRejected('attribute_not_allowed', 'Invalid id');
      continue;
    }
    if (/^data-[a-z][a-z0-9-]{0,30}$/.test(name)) {
      if (value.length > 120 || !SAFE_TEXT.test(value)) {
        throw new SvgRejected('attribute_not_allowed', `${name} has an invalid value`);
      }
      continue;
    }
    if (PRESENTATION.has(name) && element.name !== 'svg') {
      checkPresentation(name, value, element.name);
      continue;
    }
    if (element.name === 'svg' && ['viewBox', 'width', 'height'].includes(name)) {
      if (name !== 'viewBox' && !/^\d{1,5}(\.\d+)?(px)?$/.test(value)) {
        throw new SvgRejected('attribute_not_allowed', `${name} on <svg> must be a plain number`);
      }
      continue;
    }
    if (SHAPE_ATTRS[element.name]?.has(name)) continue;
    // Everything else (on*, href, xlink:*, style, class, transform, clip-path, filter, ...) is refused.
    throw new SvgRejected('attribute_not_allowed', `${name} on <${element.name}> is not allowed`);
  }
  for (const child of element.children) checkElements(child, false);
}

function checkPresentation(name: string, value: string, element: string): void {
  const ok =
    name === 'fill' || name === 'stroke'
      ? value === 'none' || COLOR.test(value)
      : name === 'stroke-width'
        ? /^\d{1,2}(\.\d+)?$/.test(value)
        : name === 'stroke-linejoin'
          ? ['round', 'miter', 'bevel'].includes(value)
          : ['round', 'butt', 'square'].includes(value);
  if (!ok) throw new SvgRejected('attribute_not_allowed', `${name} on <${element}> has an unsupported value`);
}

function parseViewBox(value: string | undefined): [number, number, number, number] {
  const parts = (value ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    throw new SvgRejected('invalid_viewbox', '<svg> needs viewBox="minX minY width height"');
  }
  const [x, y, w, h] = parts.map(round);
  if (w <= 0 || h <= 0 || w > 4000 || h > 4000 || Math.abs(x) > 4000 || Math.abs(y) > 4000) {
    throw new SvgRejected('invalid_viewbox', 'viewBox size must be between 1 and 4000');
  }
  return [x, y, w, h];
}

function num(element: SvgElement, name: string, label: string, fallback?: number): number {
  const raw = element.attrs.get(name);
  if (raw === undefined && fallback !== undefined) return fallback;
  const value = raw === undefined ? NaN : Number(raw.trim());
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(raw?.trim() ?? '') || !Number.isFinite(value)) {
    throw new SvgRejected('invalid_shape', `${label}: ${name} must be a number`);
  }
  return value;
}

/** Circles, ellipses, rectangles and polygons become path segments, so the app only renders paths. */
function shapeToSegments(element: SvgElement, budget: number, label: string): Segment[] {
  const r = round;
  switch (element.name) {
    case 'path':
      return parsePathData(element.attrs.get('d') ?? '', budget);
    case 'circle':
    case 'ellipse': {
      const cx = num(element, 'cx', label, 0),
        cy = num(element, 'cy', label, 0);
      const rx = element.name === 'circle' ? num(element, 'r', label) : num(element, 'rx', label);
      const ry = element.name === 'circle' ? rx : num(element, 'ry', label);
      if (rx <= 0 || ry <= 0) throw new SvgRejected('invalid_shape', `${label}: radius must be positive`);
      return [
        { c: 'M', v: [r(cx - rx), r(cy)] },
        { c: 'A', v: [r(rx), r(ry), 0, 1, 0, r(cx + rx), r(cy)] },
        { c: 'A', v: [r(rx), r(ry), 0, 1, 0, r(cx - rx), r(cy)] },
        { c: 'Z', v: [] },
      ];
    }
    case 'rect': {
      const x = num(element, 'x', label, 0),
        y = num(element, 'y', label, 0);
      const w = num(element, 'width', label),
        h = num(element, 'height', label);
      if (w <= 0 || h <= 0) throw new SvgRejected('invalid_shape', `${label}: width and height must be positive`);
      let rx = element.attrs.has('rx')
        ? num(element, 'rx', label)
        : element.attrs.has('ry')
          ? num(element, 'ry', label)
          : 0;
      let ry = element.attrs.has('ry') ? num(element, 'ry', label) : rx;
      rx = Math.min(Math.max(rx, 0), w / 2);
      ry = Math.min(Math.max(ry, 0), h / 2);
      if (rx === 0 || ry === 0) {
        return [
          { c: 'M', v: [r(x), r(y)] },
          { c: 'L', v: [r(x + w), r(y)] },
          { c: 'L', v: [r(x + w), r(y + h)] },
          { c: 'L', v: [r(x), r(y + h)] },
          { c: 'Z', v: [] },
        ];
      }
      const arc = (ex: number, ey: number): Segment => ({ c: 'A', v: [r(rx), r(ry), 0, 0, 1, r(ex), r(ey)] });
      return [
        { c: 'M', v: [r(x + rx), r(y)] },
        { c: 'L', v: [r(x + w - rx), r(y)] },
        arc(x + w, y + ry),
        { c: 'L', v: [r(x + w), r(y + h - ry)] },
        arc(x + w - rx, y + h),
        { c: 'L', v: [r(x + rx), r(y + h)] },
        arc(x, y + h - ry),
        { c: 'L', v: [r(x), r(y + ry)] },
        arc(x + rx, y),
        { c: 'Z', v: [] },
      ];
    }
    case 'polygon': {
      const raw = (element.attrs.get('points') ?? '').trim();
      if (!/^[\d\s,.eE+-]+$/.test(raw)) throw new SvgRejected('invalid_shape', `${label}: invalid points`);
      const values = raw.split(/[\s,]+/).map(Number);
      if (values.length < 6 || values.length % 2 || values.some((n) => !Number.isFinite(n))) {
        throw new SvgRejected('invalid_shape', `${label}: polygon needs at least 3 points`);
      }
      if (values.length / 2 > budget) throw new SvgRejected('too_complex', 'Too many points');
      const segments: Segment[] = [];
      for (let i = 0; i < values.length; i += 2) {
        segments.push({ c: i === 0 ? 'M' : 'L', v: [r(values[i]), r(values[i + 1])] });
      }
      segments.push({ c: 'Z', v: [] });
      return segments;
    }
    default:
      throw new SvgRejected('element_not_allowed', `<${element.name}> is not a shape`);
  }
}

function colorOr(value: string | undefined, fallback: string): string {
  return value && COLOR.test(value) ? value : fallback;
}

function widthOr(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return value && Number.isFinite(n) ? Math.min(Math.max(round(n), 0.5), 20) : fallback;
}

/** #abc → #aabbcc, lowercase (one canonical form for the app). */
function expandColor(color: string): string {
  const c = color.toLowerCase();
  return c.length === 4 ? `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}` : c;
}
