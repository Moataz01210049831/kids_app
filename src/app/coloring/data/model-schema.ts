import {
  COLORING_CATEGORIES,
  COLORING_DIFFICULTIES,
  type ColoringModel,
  type ColoringTemplateSummary,
} from './coloring.types';

const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
const REGION_ID = /^r-[a-z0-9][a-z0-9-]{0,47}$/;
const COLOR = /^#[0-9a-f]{6}$/;
/** Only the normalized commands the server writes (absolute M L C Q A Z, numbers with one decimal). */
const PATH = /^M(?:[MLCQAZ ,]|-?\d{1,6}(?:\.\d)?(?![\d.]))*$/;
const MAX_REGIONS = 150;
const MAX_PATHS = 2000;
const MAX_PATH_LENGTH = 200_000;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isPath = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_PATH_LENGTH && PATH.test(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Checks a downloaded (or cached) model before anything is drawn: the second validation after the
 * server's. Anything unexpected makes the whole model invalid (never partially drawn).
 */
export function parseColoringModel(raw: unknown, expected?: { slug: string; version: number }): ColoringModel | null {
  if (!isObject(raw) || raw['schema'] !== 1) return null;
  const { slug, version, viewBox, regions, highlights, details, style } = raw;
  if (typeof slug !== 'string' || !SLUG.test(slug)) return null;
  if (!Number.isInteger(version) || (version as number) < 1) return null;
  if (expected && (expected.slug !== slug || expected.version !== version)) return null;
  if (!Array.isArray(viewBox) || viewBox.length !== 4 || !viewBox.every(isNumber)) return null;
  if ((viewBox[2] as number) <= 0 || (viewBox[3] as number) <= 0) return null;
  if (!Array.isArray(regions) || regions.length === 0 || regions.length > MAX_REGIONS) return null;
  if (!Array.isArray(highlights) || !Array.isArray(details) || highlights.length + details.length > MAX_PATHS) {
    return null;
  }
  if (!isObject(style)) return null;
  const { stroke, regionWidth, detailWidth, highlight } = style;
  if (typeof stroke !== 'string' || !COLOR.test(stroke) || typeof highlight !== 'string' || !COLOR.test(highlight)) {
    return null;
  }
  if (!isNumber(regionWidth) || !isNumber(detailWidth) || regionWidth > 20 || detailWidth > 20) return null;

  const ids = new Set<string>();
  const parsedRegions: ColoringModel['regions'] = [];
  for (const region of regions) {
    if (!isObject(region)) return null;
    const { id, d, suggested } = region;
    if (typeof id !== 'string' || !REGION_ID.test(id) || ids.has(id) || !isPath(d)) return null;
    if (suggested !== undefined && (typeof suggested !== 'string' || !COLOR.test(suggested))) return null;
    ids.add(id);
    parsedRegions.push({ id, d, suggested: (suggested as string | undefined) ?? null });
  }
  if (!highlights.every(isPath) || !details.every(isPath)) return null;

  return {
    schema: 1,
    slug,
    version: version as number,
    viewBox: viewBox as [number, number, number, number],
    regions: parsedRegions,
    highlights: highlights as string[],
    details: details as string[],
    style: { stroke, regionWidth, detailWidth, highlight },
  };
}

/** One library entry from the API (unknown fields dropped, anything malformed skipped). */
export function parseSummary(raw: unknown): ColoringTemplateSummary | null {
  if (!isObject(raw)) return null;
  const { id, version, titleAr, titleEn, category, difficulty, regionCount, hasPreview, updatedAt } = raw;
  if (typeof id !== 'string' || !SLUG.test(id) || !Number.isInteger(version) || (version as number) < 1) return null;
  if (typeof titleAr !== 'string' || titleAr.length > 80 || typeof titleEn !== 'string' || titleEn.length > 80) {
    return null;
  }
  if (!(COLORING_CATEGORIES as readonly unknown[]).includes(category)) return null;
  if (!(COLORING_DIFFICULTIES as readonly unknown[]).includes(difficulty)) return null;
  if (!Number.isInteger(regionCount)) return null;
  return {
    id,
    version: version as number,
    titleAr,
    titleEn,
    category: category as ColoringTemplateSummary['category'],
    difficulty: difficulty as ColoringTemplateSummary['difficulty'],
    regionCount: regionCount as number,
    hasPreview: hasPreview === true,
    updatedAt: typeof updatedAt === 'string' ? updatedAt : '',
  };
}
