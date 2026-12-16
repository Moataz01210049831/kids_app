import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { ApiArtwork, ApiArtworkPage, ApiArtworkUsage } from '../artworks/artwork-api.types';
import type { ArtworkCategoryId } from '../models';

export type ArtworkImageVariant = 'image' | 'thumbnail';

/** Which API the request goes to: the active child's own artworks, or the parent's view. */
export type ArtworkAudience = 'child' | 'parent';

export interface ArtworkUploadInput {
  title: string;
  description: string;
  category: ArtworkCategoryId;
  /** Generated once per artwork: a retry with the same id never creates a second artwork. */
  clientUploadId: string;
  image: Blob;
}

export type ArtworkUploadEvent =
  { type: 'progress'; loaded: number; total: number | null } | { type: 'done'; artwork: ApiArtwork };

export interface ArtworkChanges {
  title?: string;
  description?: string;
  category?: ArtworkCategoryId;
}

export type ArtworkErrorCode =
  | 'network'
  | 'session-expired'
  | 'parent-locked'
  | 'not-found'
  | 'invalid-input'
  | 'too-large'
  | 'unsupported-type'
  | 'corrupt'
  | 'dimensions'
  | 'quota-child'
  | 'quota-parent'
  | 'quota-storage'
  | 'child-unavailable'
  | 'busy'
  | 'unavailable'
  | 'unknown';

export class ArtworkError extends Error {
  constructor(readonly code: ArtworkErrorCode) {
    super(code);
  }
}

/**
 * Artworks on the server. Ownership is never sent: the server takes it from the session's token, so a
 * child only ever reaches their own artworks and a parent only their children's.
 */
export interface ArtworkRepository {
  /** Upload with progress; unsubscribing cancels it. Errors are ArtworkError. */
  upload(input: ArtworkUploadInput): Observable<ArtworkUploadEvent>;
  listMine(cursor?: string | null, limit?: number): Promise<ApiArtworkPage>;
  getMine(id: string): Promise<ApiArtwork>;
  updateMine(id: string, changes: ArtworkChanges): Promise<ApiArtwork>;
  removeMine(id: string): Promise<void>;

  listForParent(options?: { childId?: string; cursor?: string | null; limit?: number }): Promise<ApiArtworkPage>;
  getForParent(id: string): Promise<ApiArtwork>;
  removeForParent(id: string): Promise<void>;
  usage(): Promise<ApiArtworkUsage>;

  /** The image bytes, fetched with the session's token (never a URL carrying a token). */
  fetchImage(audience: ArtworkAudience, id: string, variant: ArtworkImageVariant): Promise<Blob>;
}

export const ARTWORK_REPOSITORY = new InjectionToken<ArtworkRepository>('ArtworkRepository');
