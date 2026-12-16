import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';

import type { ApiArtwork, ApiArtworkUsage, ApiPublicationSummary } from '../artworks/artwork-api.types';
import { ArtworkImageCache } from '../artworks/artwork-image-cache';
import { ArtworkSession } from '../artworks/artwork-session';
import { artistOf, toArtwork } from '../artworks/to-artwork';
import { PUBLICATION_NOTICE } from '../constants/catalog';
import type { Artwork, ChildProfile, ParentStats, PublicationState, RejectionReasonId } from '../models';
import { ARTWORK_REPOSITORY, ArtworkError } from '../repositories/artwork.repository';
import { ChildrenStore } from '../state/children.store';

const PAGE_SIZE = 30;

/** The tabs of "رسومات أطفالي". */
export type ReviewTab = 'pending' | 'published' | 'all';

export interface ChildSummary {
  child: ChildProfile;
  /** Shared in Explore now. */
  published: number;
  /** Waiting for the parent's decision. */
  pending: number;
  /** All of the child's artworks. */
  total: number;
  /** Reactions received on what is published now. */
  reactions: number;
}

interface ParentGallery {
  scope: string;
  tab: ReviewTab;
  items: ApiArtwork[] | null;
  nextCursor: string | null;
  usage: ApiArtworkUsage | null;
  summary: ApiPublicationSummary | null;
}

/** Conflicts after which the parent must look at the artwork again before deciding. */
const REFRESH_ON: readonly ArtworkError['code'][] = ['invalid-state', 'stale-decision', 'content-changed', 'blocked'];

/**
 * The parent's view of their own children's artworks, from the API: browse by publication state,
 * preview, approve (publishes at once), reject with a predefined reason, take down, delete. The server
 * only returns this account's children's artworks and refuses decisions made on an older version; when
 * that happens the artwork is reloaded so the parent sees what changed.
 *
 * Data is tied to the account + parent mode it was loaded for, like every other cache.
 */
@Injectable({ providedIn: 'root' })
export class ParentReviewService {
  private readonly repo = inject(ARTWORK_REPOSITORY);
  private readonly session = inject(ArtworkSession);
  private readonly children = inject(ChildrenStore);
  private readonly images = inject(ArtworkImageCache);

  private readonly gallery = signal<ParentGallery>(empty('', 'pending'));
  private readonly current = computed(() => {
    const gallery = this.gallery();
    return this.session.audience() === 'parent' && gallery.scope === this.session.scope() ? gallery : null;
  });

  readonly tab = computed<ReviewTab>(() => this.current()?.tab ?? 'pending');

  /** The parent's children's artworks in the current tab, newest first. */
  readonly ownArtworks = computed<Artwork[]>(() => {
    const byId = new Map(this.children.children().map((c) => [c.id, c]));
    return (this.current()?.items ?? []).map((a) =>
      toArtwork(a, artistOf(byId.get(a.childId), a.childId, { withAge: true }), 'family'),
    );
  });
  readonly hasMore = computed(() => !!this.current()?.nextCursor);
  readonly usage = computed(() => this.current()?.usage ?? null);

  readonly childSummaries = computed<ChildSummary[]>(() => {
    const counts = new Map((this.usage()?.children ?? []).map((c) => [c.childId, c.artworksCount]));
    const states = new Map((this.current()?.summary?.children ?? []).map((c) => [c.childId, c]));
    return this.children.children().map((child) => {
      const entry = states.get(child.id);
      return {
        child,
        published: entry?.states.published ?? 0,
        pending: entry?.states.pending ?? 0,
        total: counts.get(child.id) ?? 0,
        reactions: entry?.reactionsReceived ?? 0,
      };
    });
  });

  readonly stats = computed<ParentStats>(() => {
    const all = this.childSummaries();
    return {
      pending: all.reduce((sum, s) => sum + s.pending, 0),
      published: all.reduce((sum, s) => sum + s.published, 0),
      reactions: all.reduce((sum, s) => sum + s.reactions, 0),
    };
  });

  constructor() {
    effect(() => {
      const scope = this.session.scope();
      untracked(() => {
        if (this.gallery().scope !== scope) this.gallery.set(empty(scope, 'pending'));
      });
    });
  }

  /** Children (with names), the artworks of the tab, usage and per-child summary. Throws (no mock fallback). */
  async load(tab: ReviewTab = this.tab()): Promise<void> {
    const scope = this.requireScope();
    const [, page, usage, summary] = await Promise.all([
      this.children.loadChildren(),
      this.repo.listForParent({ state: stateOf(tab), limit: PAGE_SIZE }),
      this.repo.usage(),
      this.repo.publicationSummary(),
    ]);
    if (this.session.scope() !== scope) return;
    this.gallery.set({ scope, tab, items: page.items, nextCursor: page.nextCursor, usage, summary });
  }

  async loadMore(): Promise<void> {
    const scope = this.requireScope();
    const current = this.current();
    if (!current?.nextCursor) return;
    const page = await this.repo.listForParent({
      state: stateOf(current.tab),
      cursor: current.nextCursor,
      limit: PAGE_SIZE,
    });
    if (this.session.scope() !== scope) return;
    this.gallery.update((g) => {
      if (g.scope !== scope || g.tab !== current.tab) return g;
      const seen = new Set((g.items ?? []).map((a) => a.id));
      return {
        ...g,
        items: [...(g.items ?? []), ...page.items.filter((a) => !seen.has(a.id))],
        nextCursor: page.nextCursor,
      };
    });
  }

  // ---------- Decisions ----------

  /** Publishes now; the parent has just accepted the privacy notice. */
  approve(artwork: Artwork): Promise<Artwork> {
    return this.decide(artwork, (decision) => this.repo.approve(artwork.id, decision, PUBLICATION_NOTICE.version));
  }

  reject(artwork: Artwork, reason: RejectionReasonId): Promise<Artwork> {
    return this.decide(artwork, (decision) => this.repo.reject(artwork.id, decision, reason));
  }

  /** Takes a published artwork out of Explore at once. */
  unpublish(artwork: Artwork): Promise<Artwork> {
    return this.decide(artwork, () => this.repo.unpublish(artwork.id));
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
    await this.refreshSummary(scope);
  }

  private async decide(
    artwork: Artwork,
    send: (decision: { revision: number; contentVersion: number }) => Promise<ApiArtwork>,
  ): Promise<Artwork> {
    const scope = this.requireScope();
    const publication = artwork.publication;
    if (!publication) throw new ArtworkError('invalid-state');
    let api: ApiArtwork;
    try {
      api = await send({ revision: publication.revision, contentVersion: publication.contentVersion });
    } catch (error) {
      if (error instanceof ArtworkError && REFRESH_ON.includes(error.code)) {
        await this.reload(scope, artwork.id).catch(() => undefined);
      } else if (error instanceof ArtworkError && error.code === 'not-found') {
        this.drop(scope, artwork.id);
      }
      throw error;
    }
    this.put(scope, api);
    await this.refreshSummary(scope);
    return this.toModel(api);
  }

  /** Fresh copy of one artwork (after a conflict), so the parent decides on what is there now. */
  private async reload(scope: string, id: string): Promise<void> {
    try {
      this.put(scope, await this.repo.getForParent(id));
    } catch (error) {
      if (error instanceof ArtworkError && error.code === 'not-found') this.drop(scope, id);
      throw error;
    }
  }

  /** Replaces the listed copy; it leaves the list if it no longer belongs to the current tab. */
  private put(scope: string, api: ApiArtwork): void {
    if (this.session.scope() !== scope) return;
    this.gallery.update((g) => {
      if (g.scope !== scope || !g.items) return g;
      const wanted = stateOf(g.tab);
      const items =
        wanted && api.publication.state !== wanted
          ? g.items.filter((a) => a.id !== api.id)
          : g.items.map((a) => (a.id === api.id ? api : a));
      return { ...g, items };
    });
  }

  private drop(scope: string, id: string): void {
    this.images.forget(id);
    if (this.session.scope() !== scope) return;
    this.gallery.update((g) =>
      g.scope === scope && g.items ? { ...g, items: g.items.filter((a) => a.id !== id) } : g,
    );
  }

  private async refreshSummary(scope: string): Promise<void> {
    const summary = await this.repo.publicationSummary().catch(() => null);
    if (!summary || this.session.scope() !== scope) return;
    this.gallery.update((g) => (g.scope === scope ? { ...g, summary } : g));
  }

  private toModel(api: ApiArtwork): Artwork {
    const child = this.children.children().find((c) => c.id === api.childId);
    return toArtwork(api, artistOf(child, api.childId, { withAge: true }), 'family');
  }

  private requireScope(): string {
    const scope = this.session.scope();
    if (!scope || this.session.audience() !== 'parent') throw new ArtworkError('session-expired');
    return scope;
  }
}

function empty(scope: string, tab: ReviewTab): ParentGallery {
  return { scope, tab, items: null, nextCursor: null, usage: null, summary: null };
}

function stateOf(tab: ReviewTab): PublicationState | undefined {
  return tab === 'all' ? undefined : tab;
}
