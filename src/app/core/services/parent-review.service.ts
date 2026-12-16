import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';

import type { ApiArtwork, ApiArtworkUsage } from '../artworks/artwork-api.types';
import { ArtworkImageCache } from '../artworks/artwork-image-cache';
import { ArtworkSession } from '../artworks/artwork-session';
import { artistOf, toArtwork } from '../artworks/to-artwork';
import type { Artwork, ChildProfile, ParentStats } from '../models';
import { ARTWORK_REPOSITORY, ArtworkError } from '../repositories/artwork.repository';
import { ChildrenStore } from '../state/children.store';

const PAGE_SIZE = 30;

export interface ChildSummary {
  child: ChildProfile;
  /** Public artworks (publishing comes in a later phase: always 0 for now). */
  published: number;
  /** Private artworks (all of them wait for the parent approval phase). */
  pending: number;
  reactions: number;
}

interface ParentGallery {
  scope: string;
  items: ApiArtwork[] | null;
  nextCursor: string | null;
  usage: ApiArtworkUsage | null;
}

/**
 * The parent's view of their own children's artworks, from the API: browse, preview and delete.
 * The server only ever returns this account's children's artworks (the parent id comes from the
 * session). Approval and publishing are later phases: every artwork is private for now.
 *
 * Data is tied to the account + parent mode it was loaded for, like every other cache.
 */
@Injectable({ providedIn: 'root' })
export class ParentReviewService {
  private readonly repo = inject(ARTWORK_REPOSITORY);
  private readonly session = inject(ArtworkSession);
  private readonly children = inject(ChildrenStore);
  private readonly images = inject(ArtworkImageCache);

  private readonly gallery = signal<ParentGallery>({ scope: '', items: null, nextCursor: null, usage: null });
  private readonly current = computed(() => {
    const gallery = this.gallery();
    return this.session.audience() === 'parent' && gallery.scope === this.session.scope() ? gallery : null;
  });

  /** The parent's children's artworks, newest first. */
  readonly ownArtworks = computed<Artwork[]>(() => {
    const byId = new Map(this.children.children().map((c) => [c.id, c]));
    return (this.current()?.items ?? []).map((a) => toArtwork(a, artistOf(byId.get(a.childId), a.childId)));
  });
  readonly hasMore = computed(() => !!this.current()?.nextCursor);
  readonly usage = computed(() => this.current()?.usage ?? null);

  /** Waiting for the parent's approval (the approval itself comes in a later phase). */
  readonly pending = computed(() => this.ownArtworks().filter((a) => a.review.parent === 'pending'));

  readonly childSummaries = computed<ChildSummary[]>(() => {
    const counts = new Map((this.usage()?.children ?? []).map((c) => [c.childId, c.artworksCount]));
    return this.children.children().map((child) => ({
      child,
      published: 0,
      pending: counts.get(child.id) ?? 0,
      reactions: 0,
    }));
  });

  readonly stats = computed<ParentStats>(() => ({
    pending: this.childSummaries().reduce((sum, s) => sum + s.pending, 0),
    published: 0,
    badges: 0,
  }));

  constructor() {
    effect(() => {
      const scope = this.session.scope();
      untracked(() => {
        if (this.gallery().scope !== scope) this.gallery.set({ scope, items: null, nextCursor: null, usage: null });
      });
    });
  }

  /** Children (with names), the newest artworks and the usage. Throws on failure (no mock fallback). */
  async load(): Promise<void> {
    const scope = this.requireScope();
    const [, page, usage] = await Promise.all([
      this.children.loadChildren(),
      this.repo.listForParent({ limit: PAGE_SIZE }),
      this.repo.usage(),
    ]);
    if (this.session.scope() !== scope) return;
    this.gallery.set({ scope, items: page.items, nextCursor: page.nextCursor, usage });
  }

  async loadMore(): Promise<void> {
    const scope = this.requireScope();
    const cursor = this.current()?.nextCursor;
    if (!cursor) return;
    const page = await this.repo.listForParent({ cursor, limit: PAGE_SIZE });
    if (this.session.scope() !== scope) return;
    this.gallery.update((g) => {
      if (g.scope !== scope) return g;
      const seen = new Set((g.items ?? []).map((a) => a.id));
      return {
        ...g,
        items: [...(g.items ?? []), ...page.items.filter((a) => !seen.has(a.id))],
        nextCursor: page.nextCursor,
      };
    });
  }

  /** Permanently deletes one of the children's artworks (the page confirms first). */
  async remove(id: string): Promise<void> {
    const scope = this.requireScope();
    const artwork = this.current()?.items?.find((a) => a.id === id);
    await this.repo.removeForParent(id);
    this.images.forget(id);
    if (this.session.scope() !== scope) return;
    this.gallery.update((g) => {
      if (g.scope !== scope) return g;
      const bytes = artwork ? artwork.image.bytes + artwork.thumbnail.bytes : 0;
      const usage =
        g.usage && artwork
          ? {
              ...g.usage,
              usedBytes: Math.max(0, g.usage.usedBytes - bytes),
              children: g.usage.children.map((c) =>
                c.childId === artwork.childId
                  ? { ...c, artworksCount: Math.max(0, c.artworksCount - 1), bytes: Math.max(0, c.bytes - bytes) }
                  : c,
              ),
            }
          : g.usage;
      return { ...g, items: (g.items ?? []).filter((a) => a.id !== id), usage };
    });
  }

  private requireScope(): string {
    const scope = this.session.scope();
    if (!scope || this.session.audience() !== 'parent') throw new ArtworkError('session-expired');
    return scope;
  }
}
