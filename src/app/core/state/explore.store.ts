import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';

import type { ApiExploreArtwork, ApiExploreReactions } from '../artworks/artwork-api.types';
import { ArtworkImageCache } from '../artworks/artwork-image-cache';
import { ArtworkSession } from '../artworks/artwork-session';
import { fromExplore } from '../artworks/to-artwork';
import type { Artwork, ReactionId, ReportReasonId } from '../models';
import { ARTWORK_REPOSITORY, ArtworkError, type ExploreQuery } from '../repositories/artwork.repository';

/** The feeds the app shows: the Explore screen and the popular strip on Home. */
export type ExploreFeedKey = 'explore' | 'home';

const PAGE_SIZE = 20;
/** Coming back to the app (or a screen) more often than this does not refetch. */
const REVALIDATE_MIN_MS = 2000;

interface Feed {
  query: ExploreQuery;
  items: ApiExploreArtwork[] | null;
  nextCursor: string | null;
  /** Request number of the load this list came from (newer loads win; older ones are dropped). */
  loadedSeq: number;
}

interface State {
  /** Account + mode + child the data belongs to. */
  scope: string;
  feeds: Partial<Record<ExploreFeedKey, Feed>>;
  details: Record<string, ApiExploreArtwork>;
  /**
   * Artworks known to be no longer shared (404, reported or hidden), with the request number at which
   * that was learned. A response to a request sent *before* that never brings them back; a response
   * to a later request is the server's current answer and wins.
   */
  gone: Record<string, number>;
}

const EMPTY = (scope: string): State => ({ scope, feeds: {}, details: {}, gone: {} });

/**
 * Explore for the active child: published artworks of all families, from the API (no mock data).
 *
 * Access can change at any time (the parent unpublishes, the artist is deactivated, the operator
 * removes an artwork), so nothing here is trusted for long: feeds are revalidated when a screen is
 * entered and when the app comes back to the foreground, an artwork that answers 404 is dropped from
 * every list and its images are released, and a slow response that was sent before such a change can
 * never put the artwork back. Everything is tied to the session scope and dropped when it changes.
 */
@Injectable({ providedIn: 'root' })
export class ExploreStore {
  private readonly repo = inject(ARTWORK_REPOSITORY);
  private readonly session = inject(ArtworkSession);
  private readonly images = inject(ArtworkImageCache);
  private readonly document = inject(DOCUMENT);

  private readonly state = signal<State>(EMPTY(''));
  private readonly current = computed(() => {
    const state = this.state();
    return this.session.audience() === 'child' && state.scope === this.session.scope() ? state : null;
  });
  private seq = 0;
  private lastRevalidate = 0;
  private readonly busy = signal<Partial<Record<ExploreFeedKey, number>>>({});

  constructor() {
    effect(() => {
      const scope = this.session.scope();
      untracked(() => {
        if (this.state().scope !== scope) this.state.set(EMPTY(scope));
      });
    });
    // Back from the background (Android resume, tab switch): what was shared may have changed.
    const onVisible = () => {
      if (this.document.visibilityState === 'visible') void this.revalidate().catch(() => undefined);
    };
    this.document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => this.document.removeEventListener('visibilitychange', onVisible));
  }

  // ---------- Reads ----------

  items(key: ExploreFeedKey): Artwork[] {
    const state = this.current();
    const feed = state?.feeds[key];
    return (feed?.items ?? []).filter((a) => !(a.id in state!.gone)).map(fromExplore);
  }

  loaded(key: ExploreFeedKey): boolean {
    return (this.current()?.feeds[key]?.items ?? null) !== null;
  }

  hasMore(key: ExploreFeedKey): boolean {
    return !!this.current()?.feeds[key]?.nextCursor;
  }

  loading(key: ExploreFeedKey): boolean {
    return (this.busy()[key] ?? 0) > 0;
  }

  /** The cached copy of a shared artwork (list or details), if it is still known to be shared. */
  find(id: string): Artwork | undefined {
    const state = this.current();
    if (!state || id in state.gone) return undefined;
    const api = state.details[id] ?? this.allItems(state).find((a) => a.id === id);
    return api ? fromExplore(api) : undefined;
  }

  // ---------- Loading ----------

  /** First page of a feed for this query. Throws ArtworkError. */
  async load(key: ExploreFeedKey, query: Omit<ExploreQuery, 'cursor'>): Promise<void> {
    const scope = this.requireScope();
    const seq = ++this.seq;
    const full: ExploreQuery = { limit: PAGE_SIZE, ...query, cursor: null };
    const page = await this.track(key, () => this.repo.explore(full));
    this.apply(scope, (state) => {
      const previous = state.feeds[key];
      if (previous && previous.loadedSeq > seq) return state; // a newer load already answered
      const gone = this.clearedTombstones(state.gone, page.items, seq);
      return {
        ...state,
        gone,
        feeds: {
          ...state.feeds,
          [key]: { query: full, items: dropGone(page.items, gone, seq), nextCursor: page.nextCursor, loadedSeq: seq },
        },
      };
    });
  }

  async loadMore(key: ExploreFeedKey): Promise<void> {
    const scope = this.requireScope();
    const feed = this.current()?.feeds[key];
    if (!feed?.nextCursor || this.loading(key)) return;
    const seq = ++this.seq;
    const page = await this.track(key, () => this.repo.explore({ ...feed.query, cursor: feed.nextCursor }));
    this.apply(scope, (state) => {
      const now = state.feeds[key];
      // The feed was reloaded meanwhile: this page belongs to the old list.
      if (!now || now.loadedSeq !== feed.loadedSeq || !now.items) return state;
      const seen = new Set(now.items.map((a) => a.id));
      const fresh = dropGone(page.items, state.gone, seq).filter((a) => !seen.has(a.id));
      return {
        ...state,
        feeds: { ...state.feeds, [key]: { ...now, items: [...now.items, ...fresh], nextCursor: page.nextCursor } },
      };
    });
  }

  /** Reloads every feed already shown in this scope (screen entered, app resumed). */
  async revalidate(force = false): Promise<void> {
    const state = this.current();
    if (!state) return;
    const now = Date.now();
    if (!force && now - this.lastRevalidate < REVALIDATE_MIN_MS) return;
    this.lastRevalidate = now;
    const feeds = Object.entries(state.feeds) as [ExploreFeedKey, Feed][];
    await Promise.all(
      feeds.map(([key, feed]) => {
        const { cursor: _cursor, ...query } = feed.query;
        return this.load(key, query);
      }),
    );
  }

  /** A shared artwork, fresh from the server. 404 → it is dropped everywhere (ArtworkError not-found). */
  async details(id: string): Promise<Artwork> {
    const scope = this.requireScope();
    const seq = ++this.seq;
    let api: ApiExploreArtwork;
    try {
      api = await this.repo.exploreDetails(id);
    } catch (error) {
      if (error instanceof ArtworkError && error.code === 'not-found') this.markGone(scope, id, seq);
      throw error;
    }
    let stillShared = false;
    this.apply(scope, (state) => {
      if ((state.gone[id] ?? -1) > seq) return state;
      stillShared = true;
      const gone = { ...state.gone };
      delete gone[id];
      return { ...state, gone, details: { ...state.details, [id]: api }, feeds: this.patchFeeds(state, id, api) };
    });
    if (!stillShared) throw new ArtworkError('not-found');
    return fromExplore(api);
  }

  // ---------- Reactions, reports, hiding ----------

  /** Sends or takes back one predefined reaction. Returns the new counts. */
  async toggleReaction(id: string, reaction: ReactionId, on: boolean): Promise<ApiExploreReactions> {
    const scope = this.requireScope();
    const seq = ++this.seq;
    let reactions: ApiExploreReactions;
    try {
      reactions = on ? await this.repo.react(id, reaction) : await this.repo.unreact(id, reaction);
    } catch (error) {
      if (error instanceof ArtworkError && error.code === 'not-found') this.markGone(scope, id, seq);
      throw error;
    }
    this.apply(scope, (state) => {
      if ((state.gone[id] ?? -1) > seq) return state;
      const update = (a: ApiExploreArtwork) => (a.id === id ? { ...a, reactions } : a);
      const details = state.details[id] ? { ...state.details, [id]: update(state.details[id]) } : state.details;
      const feeds = Object.fromEntries(
        Object.entries(state.feeds).map(([key, feed]) => [key, { ...feed, items: feed.items?.map(update) ?? null }]),
      );
      return { ...state, details, feeds };
    });
    return reactions;
  }

  /** Reports an artwork; it disappears from this child's Explore right away. */
  async report(id: string, reason: ReportReasonId): Promise<void> {
    const scope = this.requireScope();
    await this.repo.report(id, reason);
    this.markGone(scope, id, ++this.seq);
  }

  /** "Don't show me this": hidden from this child's Explore. */
  async hide(id: string): Promise<void> {
    const scope = this.requireScope();
    await this.repo.hide(id);
    this.markGone(scope, id, ++this.seq);
  }

  /** Reports the artist of this artwork: none of their artworks are shown to this child any more. */
  async reportArtist(id: string, reason: ReportReasonId): Promise<void> {
    const scope = this.requireScope();
    await this.repo.reportArtist(id, reason);
    await this.afterArtistHidden(scope, id);
  }

  /** "Hide all artworks from this artist" (only the parent can show them again). */
  async hideArtist(id: string): Promise<void> {
    const scope = this.requireScope();
    await this.repo.hideArtist(id);
    await this.afterArtistHidden(scope, id);
  }

  /**
   * The feeds don't know who drew what (no artist ids reach the app), so the lists already shown are
   * reloaded: the server leaves the hidden artist out of them.
   */
  private async afterArtistHidden(scope: string, id: string): Promise<void> {
    this.markGone(scope, id, ++this.seq);
    this.apply(scope, (state) => ({ ...state, details: {} }));
    await this.revalidate(true).catch(() => undefined);
  }

  // ---------- helpers ----------

  private markGone(scope: string, id: string, seq: number): void {
    this.images.forget(id);
    this.apply(scope, (state) => {
      const details = { ...state.details };
      delete details[id];
      const feeds = Object.fromEntries(
        Object.entries(state.feeds).map(([key, feed]) => [
          key,
          { ...feed, items: feed.items?.filter((a) => a.id !== id) ?? null },
        ]),
      );
      return { ...state, details, feeds, gone: { ...state.gone, [id]: Math.max(seq, state.gone[id] ?? 0) } };
    });
  }

  private patchFeeds(state: State, id: string, api: ApiExploreArtwork): State['feeds'] {
    return Object.fromEntries(
      Object.entries(state.feeds).map(([key, feed]) => [
        key,
        { ...feed, items: feed.items?.map((a) => (a.id === id ? api : a)) ?? null },
      ]),
    );
  }

  private clearedTombstones(gone: State['gone'], items: ApiExploreArtwork[], seq: number): State['gone'] {
    const next = { ...gone };
    for (const item of items) if ((next[item.id] ?? Infinity) < seq) delete next[item.id];
    return next;
  }

  private allItems(state: State): ApiExploreArtwork[] {
    return Object.values(state.feeds).flatMap((feed) => feed?.items ?? []);
  }

  /** Applies a change only if the session is still the one the request was made in. */
  private apply(scope: string, change: (state: State) => State): void {
    if (this.session.scope() !== scope) return;
    // The scope effect may not have run yet (first load right after entering child mode).
    this.state.update((state) => change(state.scope === scope ? state : EMPTY(scope)));
  }

  private requireScope(): string {
    const scope = this.session.scope();
    if (!scope || this.session.audience() !== 'child') throw new ArtworkError('session-expired');
    return scope;
  }

  private async track<T>(key: ExploreFeedKey, work: () => Promise<T>): Promise<T> {
    this.busy.update((b) => ({ ...b, [key]: (b[key] ?? 0) + 1 }));
    try {
      return await work();
    } finally {
      this.busy.update((b) => ({ ...b, [key]: (b[key] ?? 1) - 1 }));
    }
  }
}

/** Items that a newer piece of knowledge says are no longer shared are left out. */
function dropGone(items: ApiExploreArtwork[], gone: State['gone'], seq: number): ApiExploreArtwork[] {
  return items.filter((a) => (gone[a.id] ?? -1) < seq);
}
