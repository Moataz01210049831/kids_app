import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, InjectionToken, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { API_BASE_URL } from '../../core/api/api-config';

import {
  ColoringError,
  type ColoringLibraryFilter,
  type ColoringLibraryPage,
  type ColoringModel,
} from './coloring.types';
import { parseColoringModel, parseSummary } from './model-schema';

export interface ColoringRepository {
  /** One page of visible templates (current versions). Throws ColoringError. */
  library(filter: ColoringLibraryFilter, cursor: string | null, limit: number): Promise<ColoringLibraryPage>;
  /** A version's model, validated. Throws ColoringError ('invalid-model' if it fails validation). */
  model(slug: string, version: number): Promise<ColoringModel>;
  /** A version's preview image. Throws ColoringError. */
  preview(slug: string, version: number): Promise<Blob>;
}

export const COLORING_REPOSITORY = new InjectionToken<ColoringRepository>('ColoringRepository', {
  providedIn: 'root',
  factory: () => inject(RestColoringRepository),
});

export function toColoringError(error: unknown): ColoringError {
  if (error instanceof ColoringError) return error;
  if (!(error instanceof HttpErrorResponse)) return new ColoringError('unknown');
  if (error.status === 0 || error.status >= 500) return new ColoringError('network');
  if (error.status === 401 || error.status === 403) return new ColoringError('session-expired');
  if (error.status === 404) return new ColoringError('not-found');
  return new ColoringError('unknown');
}

/**
 * /v1/coloring/templates (the auth interceptor adds the current token). Template content is the
 * operator's, not personal data; no family data is sent.
 */
@Injectable({ providedIn: 'root' })
export class RestColoringRepository implements ColoringRepository {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);

  async library(filter: ColoringLibraryFilter, cursor: string | null, limit: number): Promise<ColoringLibraryPage> {
    let params = new HttpParams().set('limit', String(limit));
    if (filter.category) params = params.set('category', filter.category);
    if (filter.difficulty) params = params.set('difficulty', filter.difficulty);
    if (cursor) params = params.set('cursor', cursor);
    try {
      const body = await firstValueFrom(this.http.get<unknown>(`${this.api}/coloring/templates`, { params }));
      const raw = body as { items?: unknown; nextCursor?: unknown };
      const items = Array.isArray(raw?.items) ? raw.items.map(parseSummary).filter((s) => s !== null) : [];
      const nextCursor =
        typeof raw?.nextCursor === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(raw.nextCursor) ? raw.nextCursor : null;
      return { items, nextCursor };
    } catch (error) {
      throw toColoringError(error);
    }
  }

  async model(slug: string, version: number): Promise<ColoringModel> {
    let body: unknown;
    try {
      body = await firstValueFrom(this.http.get<unknown>(this.versionUrl(slug, version, 'model')));
    } catch (error) {
      throw toColoringError(error);
    }
    const model = parseColoringModel(body, { slug, version });
    if (!model) throw new ColoringError('invalid-model');
    return model;
  }

  async preview(slug: string, version: number): Promise<Blob> {
    try {
      const blob = await firstValueFrom(
        this.http.get(this.versionUrl(slug, version, 'preview'), { responseType: 'blob' }),
      );
      if (blob.type && blob.type !== 'image/webp') throw new ColoringError('invalid-model');
      return blob;
    } catch (error) {
      throw toColoringError(error);
    }
  }

  private versionUrl(slug: string, version: number, file: 'model' | 'preview'): string {
    return `${this.api}/coloring/templates/${encodeURIComponent(slug)}/versions/${version}/${file}`;
  }
}
