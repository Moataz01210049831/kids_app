import { Injectable, computed, inject, signal } from '@angular/core';

import { COLORING_REPOSITORY } from '../data/coloring.repository';
import { ColoringError, type ColoringLibraryFilter, type ColoringTemplateSummary } from '../data/coloring.types';
import { ColoringDbProvider } from '../storage/coloring-db.provider';

export const LIBRARY_PAGE_SIZE = 24;
const ALL = 'all|all';

const filterKey = (f: ColoringLibraryFilter) => `${f.category ?? 'all'}|${f.difficulty ?? 'all'}`;

interface LibraryState {
  key: string;
  items: ColoringTemplateSummary[];
  nextCursor: string | null;
  loading: boolean;
  /** The list comes from the device (no connection). */
  offline: boolean;
  error: ColoringError | null;
}

/**
 * The template library, page by page from the server (infinite scroll). Each filter's last list is kept
 * on the device, so the library still shows (offline) what was seen before.
 */
@Injectable({ providedIn: 'root' })
export class ColoringLibraryStore {
  private readonly repo = inject(COLORING_REPOSITORY);
  private readonly provider = inject(ColoringDbProvider);

  readonly filter = signal<ColoringLibraryFilter>({ category: null, difficulty: null });
  private readonly state = signal<LibraryState>({
    key: '',
    items: [],
    nextCursor: null,
    loading: false,
    offline: false,
    error: null,
  });
  readonly items = computed(() => this.state().items);
  readonly loading = computed(() => this.state().loading);
  readonly offline = computed(() => this.state().offline);
  readonly error = computed(() => this.state().error);
  readonly hasMore = computed(() => !!this.state().nextCursor && !this.state().offline);
  private generation = 0;

  setFilter(filter: ColoringLibraryFilter): Promise<void> {
    this.filter.set(filter);
    return this.reload();
  }

  /** First page for the current filter (falls back to the device copy when offline). */
  async reload(): Promise<void> {
    const filter = this.filter();
    const key = filterKey(filter);
    const generation = ++this.generation;
    this.state.update((s) => ({
      ...s,
      key,
      loading: true,
      error: null,
      ...(s.key === key ? {} : { items: [], nextCursor: null }),
    }));
    try {
      const page = await this.repo.library(filter, null, LIBRARY_PAGE_SIZE);
      if (generation !== this.generation) return;
      this.state.set({
        key,
        items: page.items,
        nextCursor: page.nextCursor,
        loading: false,
        offline: false,
        error: null,
      });
      void this.snapshot(key, page.items);
    } catch (error) {
      if (generation !== this.generation) return;
      const failure = error instanceof ColoringError ? error : new ColoringError('unknown');
      const cached = failure.code === 'network' ? await this.cached(filter) : null;
      if (generation !== this.generation) return;
      this.state.set({
        key,
        items: cached ?? [],
        nextCursor: null,
        loading: false,
        offline: cached !== null,
        error: cached ? null : failure,
      });
    }
  }

  async loadMore(): Promise<void> {
    const s = this.state();
    if (!s.nextCursor || s.loading || s.offline) return;
    const generation = this.generation;
    this.state.update((x) => ({ ...x, loading: true }));
    try {
      const page = await this.repo.library(this.filter(), s.nextCursor, LIBRARY_PAGE_SIZE);
      if (generation !== this.generation) return;
      const seen = new Set(this.state().items.map((i) => i.id));
      const items = [...this.state().items, ...page.items.filter((i) => !seen.has(i.id))];
      this.state.update((x) => ({ ...x, items, nextCursor: page.nextCursor, loading: false }));
      void this.snapshot(s.key, items);
    } catch {
      if (generation === this.generation) this.state.update((x) => ({ ...x, loading: false }));
    }
  }

  find(slug: string): ColoringTemplateSummary | null {
    return this.items().find((i) => i.id === slug) ?? null;
  }

  private async snapshot(key: string, items: ColoringTemplateSummary[]): Promise<void> {
    try {
      await (await this.provider.db()).putLibrary({ key, items, savedAt: Date.now() });
    } catch {
      // Device full: the online list still works.
    }
  }

  /** The device copy for this filter, or the unfiltered copy filtered here. */
  private async cached(filter: ColoringLibraryFilter): Promise<ColoringTemplateSummary[] | null> {
    try {
      const db = await this.provider.db();
      const exact = await db.getLibrary(filterKey(filter));
      if (exact) return exact.items;
      const all = await db.getLibrary(ALL);
      if (!all) return null;
      return all.items.filter(
        (i) =>
          (!filter.category || i.category === filter.category) &&
          (!filter.difficulty || i.difficulty === filter.difficulty),
      );
    } catch {
      return null;
    }
  }
}
