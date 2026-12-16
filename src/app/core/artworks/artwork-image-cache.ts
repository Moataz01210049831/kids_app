import { Injectable, effect, inject, untracked } from '@angular/core';

import type { Artwork, ArtworkSource } from '../models';
import {
  ARTWORK_REPOSITORY,
  ArtworkError,
  type ArtworkAudience,
  type ArtworkImageVariant,
} from '../repositories/artwork.repository';

import { ArtworkSession } from './artwork-session';

/** Object URLs kept in memory; older ones are released first. */
const MAX_ENTRIES = 120;

interface Entry {
  url: Promise<string>;
  objectUrl: string | null;
}

/**
 * Artwork images as object URLs. The bytes are fetched with the session's token (never a URL carrying
 * a token) and kept in memory only, never on disk. Everything is revoked when the scope (account, mode,
 * child) changes, and a fetch that finishes after a change is thrown away. Explore images are also
 * forgotten as soon as the artwork stops being shared (see ExploreStore). Images that were already
 * shown on a device can't be taken back remotely; this only stops showing them from now on.
 */
@Injectable({ providedIn: 'root' })
export class ArtworkImageCache {
  private readonly repo = inject(ARTWORK_REPOSITORY);
  private readonly session = inject(ArtworkSession);

  private readonly entries = new Map<string, Entry>();
  private scope = '';

  constructor() {
    effect(() => {
      const scope = this.session.scope();
      untracked(() => this.reset(scope));
    });
  }

  /** An object URL for the image. Throws ArtworkError (e.g. not-found, session-expired). */
  url(artwork: Pick<Artwork, 'id' | 'source'>, variant: ArtworkImageVariant): Promise<string> {
    const audience = audienceFor(artwork.source);
    if (!audience || this.session.audience() !== (audience === 'parent' ? 'parent' : 'child')) {
      return Promise.reject(new ArtworkError('session-expired'));
    }
    const artworkId = artwork.id;
    this.syncScope();
    const key = `${audience}|${variant}|${artworkId}`;
    const existing = this.entries.get(key);
    if (existing) {
      // Most recently used goes last.
      this.entries.delete(key);
      this.entries.set(key, existing);
      return existing.url;
    }

    const scope = this.scope;
    const entry: Entry = { url: Promise.resolve(''), objectUrl: null };
    entry.url = this.repo.fetchImage(audience, artworkId, variant).then((blob) => {
      if (this.scope !== scope || this.entries.get(key) !== entry) {
        // The session changed (or the image was forgotten) meanwhile: don't keep or show it.
        throw new ArtworkError('session-expired');
      }
      entry.objectUrl = URL.createObjectURL(blob);
      return entry.objectUrl;
    });
    entry.url.catch(() => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
    });
    this.entries.set(key, entry);
    this.evict();
    return entry.url;
  }

  /** After a deletion, or when an artwork is no longer shared: releases all its images. */
  forget(artworkId: string): void {
    for (const key of [...this.entries.keys()]) {
      if (key.endsWith(`|${artworkId}`)) this.release(key);
    }
  }

  get size(): number {
    return this.entries.size;
  }

  private syncScope(): void {
    const scope = this.session.scope();
    if (scope !== this.scope) this.reset(scope);
  }

  private reset(scope: string): void {
    for (const key of [...this.entries.keys()]) this.release(key);
    this.scope = scope;
  }

  private evict(): void {
    while (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.release(oldest);
    }
  }

  private release(key: string): void {
    const entry = this.entries.get(key);
    this.entries.delete(key);
    if (entry?.objectUrl) URL.revokeObjectURL(entry.objectUrl);
  }
}

function audienceFor(source: ArtworkSource): ArtworkAudience | null {
  switch (source) {
    case 'own':
      return 'child';
    case 'explore':
      return 'explore';
    case 'family':
      return 'parent';
    default:
      return null;
  }
}
