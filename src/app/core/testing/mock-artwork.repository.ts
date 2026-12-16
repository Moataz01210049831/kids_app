import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import type { ApiArtwork, ApiArtworkPage, ApiArtworkUsage } from '../artworks/artwork-api.types';
import {
  ArtworkError,
  type ArtworkAudience,
  type ArtworkChanges,
  type ArtworkImageVariant,
  type ArtworkRepository,
  type ArtworkUploadEvent,
  type ArtworkUploadInput,
} from '../repositories/artwork.repository';

import { MockAuthRepository } from './mock-auth.repository';

interface Stored extends ApiArtwork {
  parentId: string;
  clientUploadId: string;
}

/**
 * In-memory artworks backend for unit tests only (registered in src/test-providers.ts). Mirrors the
 * server's ownership rules: a child sees only their own artworks, a parent only their children's,
 * anything else is not-found; an upload retried with the same clientUploadId returns the first one.
 */
@Injectable()
export class MockArtworkRepository implements ArtworkRepository {
  private readonly auth = inject(MockAuthRepository);
  private readonly items: Stored[] = [];
  private seq = 0;
  /** Set by a test to make the next calls fail. */
  failWith: ArtworkError | null = null;
  readonly imageRequests: string[] = [];

  upload(input: ArtworkUploadInput): Observable<ArtworkUploadEvent> {
    return new Observable<ArtworkUploadEvent>((subscriber) => {
      let cancelled = false;
      // Like a real request, the upload carries the session it was sent with.
      let owner: { parentId: string; childId: string } | null = null;
      let sendError: unknown = null;
      try {
        owner = this.child();
      } catch (error) {
        sendError = error;
      }
      queueMicrotask(() => {
        if (cancelled) return;
        try {
          if (!owner) throw sendError;
          this.fail();
          const { parentId, childId } = owner;
          subscriber.next({ type: 'progress', loaded: input.image.size, total: input.image.size });
          const existing = this.items.find((a) => a.childId === childId && a.clientUploadId === input.clientUploadId);
          const artwork = existing ?? this.create(parentId, childId, input);
          subscriber.next({ type: 'done', artwork: strip(artwork) });
          subscriber.complete();
        } catch (error) {
          subscriber.error(error);
        }
      });
      return () => (cancelled = true);
    });
  }

  async listMine(cursor?: string | null, limit = 20): Promise<ApiArtworkPage> {
    this.fail();
    const { childId } = this.child();
    return paginate(
      this.items.filter((a) => a.childId === childId),
      cursor,
      limit,
    );
  }

  async getMine(id: string): Promise<ApiArtwork> {
    return strip(this.mine(id));
  }

  async updateMine(id: string, changes: ArtworkChanges): Promise<ApiArtwork> {
    const artwork = this.mine(id);
    Object.assign(artwork, { ...changes, updatedAt: new Date().toISOString() });
    return strip(artwork);
  }

  async removeMine(id: string): Promise<void> {
    this.drop(this.mine(id));
  }

  async listForParent(
    options: { childId?: string; cursor?: string | null; limit?: number } = {},
  ): Promise<ApiArtworkPage> {
    this.fail();
    const parentId = this.parent();
    return paginate(
      this.items.filter((a) => a.parentId === parentId && (!options.childId || a.childId === options.childId)),
      options.cursor,
      options.limit ?? 20,
    );
  }

  async getForParent(id: string): Promise<ApiArtwork> {
    return strip(this.parents(id));
  }

  async removeForParent(id: string): Promise<void> {
    this.drop(this.parents(id));
  }

  async usage(): Promise<ApiArtworkUsage> {
    this.fail();
    const parentId = this.parent();
    const own = this.items.filter((a) => a.parentId === parentId);
    const children = new Map<string, { childId: string; artworksCount: number; bytes: number }>();
    for (const a of own) {
      const entry = children.get(a.childId) ?? { childId: a.childId, artworksCount: 0, bytes: 0 };
      entry.artworksCount += 1;
      entry.bytes += a.image.bytes + a.thumbnail.bytes;
      children.set(a.childId, entry);
    }
    return {
      usedBytes: own.reduce((sum, a) => sum + a.image.bytes + a.thumbnail.bytes, 0),
      limitBytes: 500 * 1024 * 1024,
      maxArtworksPerChild: 300,
      children: [...children.values()],
    };
  }

  async fetchImage(audience: ArtworkAudience, id: string, variant: ArtworkImageVariant): Promise<Blob> {
    this.imageRequests.push(`${audience}:${variant}:${id}`);
    if (audience === 'child') this.mine(id);
    else this.parents(id);
    return new Blob([`${variant}:${id}`], { type: 'image/webp' });
  }

  /** All stored artworks, as the server would see them (test assertions only). */
  get all(): readonly Stored[] {
    return this.items;
  }

  private create(parentId: string, childId: string, input: ArtworkUploadInput): Stored {
    const now = new Date(Date.UTC(2026, 0, 1, 0, 0, this.seq)).toISOString();
    const artwork: Stored = {
      id: `a${++this.seq}`,
      parentId,
      childId,
      clientUploadId: input.clientUploadId,
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category,
      image: { width: 800, height: 600, bytes: 1000, mimeType: 'image/webp' },
      thumbnail: { width: 480, height: 360, bytes: 100, mimeType: 'image/webp' },
      visibility: 'private',
      parentApproval: 'pending',
      moderation: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    this.items.unshift(artwork);
    return artwork;
  }

  private mine(id: string): Stored {
    this.fail();
    const { childId } = this.child();
    const artwork = this.items.find((a) => a.id === id && a.childId === childId);
    if (!artwork) throw new ArtworkError('not-found');
    return artwork;
  }

  private parents(id: string): Stored {
    this.fail();
    const parentId = this.parent();
    const artwork = this.items.find((a) => a.id === id && a.parentId === parentId);
    if (!artwork) throw new ArtworkError('not-found');
    return artwork;
  }

  private drop(artwork: Stored): void {
    this.items.splice(this.items.indexOf(artwork), 1);
  }

  private child(): { parentId: string; childId: string } {
    const child = this.auth.activeChild();
    const uid = this.auth.user()?.uid;
    if (this.auth.mode() !== 'child' || !child || !uid) throw new ArtworkError('session-expired');
    return { parentId: uid, childId: child.id };
  }

  private parent(): string {
    const uid = this.auth.user()?.uid;
    if (this.auth.mode() !== 'parent' || !uid) throw new ArtworkError('session-expired');
    if (this.auth.parentLocked()) throw new ArtworkError('parent-locked');
    return uid;
  }

  private fail(): void {
    if (this.failWith) throw this.failWith;
  }
}

function strip({ parentId: _parent, clientUploadId: _upload, ...artwork }: Stored): ApiArtwork {
  return { ...artwork, image: { ...artwork.image }, thumbnail: { ...artwork.thumbnail } };
}

function paginate(items: Stored[], cursor: string | null | undefined, limit: number): ApiArtworkPage {
  const start = cursor ? Number(cursor) : 0;
  const slice = items.slice(start, start + limit);
  const next = start + limit < items.length ? String(start + limit) : null;
  return { items: slice.map(strip), nextCursor: next };
}
