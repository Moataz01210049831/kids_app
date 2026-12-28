/** Template categories and difficulties (same ids as the server). */
export const COLORING_CATEGORIES = ['animals', 'space', 'nature', 'vehicles', 'fantasy', 'underwater'] as const;
export type ColoringCategory = (typeof COLORING_CATEGORIES)[number];
export const COLORING_DIFFICULTIES = ['easy', 'medium', 'advanced'] as const;
export type ColoringDifficulty = (typeof COLORING_DIFFICULTIES)[number];

export const CATEGORY_LABELS: Record<ColoringCategory, { label: string; emoji: string }> = {
  animals: { label: 'حيوانات', emoji: '🐻' },
  space: { label: 'فضاء', emoji: '🚀' },
  nature: { label: 'طبيعة', emoji: '🌼' },
  vehicles: { label: 'مركبات', emoji: '🚗' },
  fantasy: { label: 'خيال', emoji: '🏰' },
  underwater: { label: 'تحت البحر', emoji: '🐠' },
};

export const DIFFICULTY_LABELS: Record<ColoringDifficulty, string> = {
  easy: 'سهل',
  medium: 'متوسط',
  advanced: 'متقدم',
};

/** One template of the library, at its current version. */
export interface ColoringTemplateSummary {
  /** The slug (stable id). */
  id: string;
  version: number;
  titleAr: string;
  titleEn: string;
  category: ColoringCategory;
  difficulty: ColoringDifficulty;
  regionCount: number;
  hasPreview: boolean;
  updatedAt: string;
}

export interface ColoringLibraryPage {
  items: ColoringTemplateSummary[];
  nextCursor: string | null;
}

export interface ColoringLibraryFilter {
  category: ColoringCategory | null;
  difficulty: ColoringDifficulty | null;
}

export interface ColoringRegion {
  id: string;
  d: string;
  suggested: string | null;
}

/** The region model (schema 1), validated by the app before it is drawn. */
export interface ColoringModel {
  schema: 1;
  slug: string;
  version: number;
  viewBox: [number, number, number, number];
  regions: ColoringRegion[];
  highlights: string[];
  details: string[];
  style: { stroke: string; regionWidth: number; detailWidth: number; highlight: string };
}

/** `slug@version`: the key of a template version on the device. */
export const templateKey = (slug: string, version: number): string => `${slug}@${version}`;

export type ColoringErrorCode = 'network' | 'not-found' | 'session-expired' | 'invalid-model' | 'unknown';

export class ColoringError extends Error {
  constructor(readonly code: ColoringErrorCode) {
    super(code);
    this.name = 'ColoringError';
  }
}
