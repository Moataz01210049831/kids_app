import { Injectable } from '@angular/core';

import type { ColoringRepository } from '../data/coloring.repository';
import {
  ColoringError,
  type ColoringLibraryFilter,
  type ColoringLibraryPage,
  type ColoringModel,
  type ColoringTemplateSummary,
} from '../data/coloring.types';

/** A small valid model: a background and `count` squares. */
export function sampleModel(slug = 'teddy-bear', version = 1, count = 3): ColoringModel {
  const regions = [{ id: 'r-bg', d: 'M0,0 L800,0 L800,1000 L0,1000 Z', suggested: '#e3f2fd' }];
  for (let i = 0; i < count - 1; i++) {
    const x = 100 + i * 220;
    regions.push({
      id: `r-box-${i + 1}`,
      d: `M${x},100 L${x + 200},100 L${x + 200},300 L${x},300 Z`,
      suggested: '#ff7043',
    });
  }
  return {
    schema: 1,
    slug,
    version,
    viewBox: [0, 0, 800, 1000],
    regions,
    highlights: ['M10,10 L20,10 L20,20 Z'],
    details: ['M10,500 L700,500'],
    style: { stroke: '#2b2238', regionWidth: 5, detailWidth: 3.5, highlight: '#ffffff' },
  };
}

export function summary(id: string, extra: Partial<ColoringTemplateSummary> = {}): ColoringTemplateSummary {
  return {
    id,
    version: 1,
    titleAr: `رسمة ${id}`,
    titleEn: id,
    category: 'animals',
    difficulty: 'easy',
    regionCount: 3,
    hasPreview: false,
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  };
}

/** In-memory server for the stores' tests. `online = false` simulates no connection. */
@Injectable()
export class FakeColoringRepository implements ColoringRepository {
  online = true;
  templates: ColoringTemplateSummary[] = [];
  models = new Map<string, ColoringModel>();
  modelCalls = 0;

  async library(filter: ColoringLibraryFilter, cursor: string | null, limit: number): Promise<ColoringLibraryPage> {
    if (!this.online) throw new ColoringError('network');
    const all = this.templates.filter(
      (t) =>
        (!filter.category || t.category === filter.category) &&
        (!filter.difficulty || t.difficulty === filter.difficulty),
    );
    const start = cursor ? Number(cursor) : 0;
    const items = all.slice(start, start + limit);
    return { items, nextCursor: start + limit < all.length ? String(start + limit) : null };
  }

  async model(slug: string, version: number): Promise<ColoringModel> {
    this.modelCalls++;
    if (!this.online) throw new ColoringError('network');
    const model = this.models.get(`${slug}@${version}`) ?? sampleModel(slug, version);
    return structuredClone(model);
  }

  async preview(): Promise<Blob> {
    if (!this.online) throw new ColoringError('network');
    return new Blob(['x'], { type: 'image/webp' });
  }
}
