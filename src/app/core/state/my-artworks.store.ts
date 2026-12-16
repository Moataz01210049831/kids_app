import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { type Observable, tap } from 'rxjs';

import type { ApiArtwork } from '../artworks/artwork-api.types';
import { ArtworkImageCache } from '../artworks/artwork-image-cache';
import { ArtworkSession } from '../artworks/artwork-session';
import { artistOf, toArtwork } from '../artworks/to-artwork';
import type { Artwork } from '../models';
import {
  ARTWORK_REPOSITORY,
  ArtworkError,
  type ArtworkChanges,
  type ArtworkUploadEvent,
  type ArtworkUploadInput,
} from '../repositories/artwork.repository';
import { DEVICE_SESSION } from '../repositories/device-session';

const PAGE_SIZE = 20;

interface Gallery {
  /** Account + mode + child the list belongs to. */
  scope: string;
  /** null = not loaded for this scope. */
  items: ApiArtwork[] | null;
  nextCursor: string | null;
}

/**
 * The active child's private gallery, from the API (no mock data, no local copies).
 *
 * The list is tied to the scope it was loaded for (account + mode + child): after a sibling switch, a
 * return to parent mode or a sign-out it reads as empty, and any answer that arrives for the previous
 * scope (a slow page, a finished upload) is ignored.
 */
@Injectable({ providedIn: 'root' })
export class MyArtworksStore {
  private readonly repo = inject(ARTWORK_REPOSITORY);
  private readonly session = inject(ArtworkSession);
  private readonly device = inject(DEVICE_SESSION);
  private readonly images = inject(ArtworkImageCache);

  private readonly gallery = signal<Gallery>({ scope: '', items: null, nextCursor: null });
  private readonly current = computed(() => {
    const gallery = this.gallery();
    const scope = this.session.scope();
    return scope && gallery.scope === scope && this.session.audience() === 'child' ? gallery : null;
  });
  private readonly busy = signal(0);

  readonly items = computed<Artwork[]>(() => {
    const child = this.device.activeChild();
    return (this.current()?.items ?? []).map((a) => toArtwork(a, artistOf(child, a.childId), 'own'));
  });
  readonly loaded = computed(() => (this.current()?.items ?? null) !== null);
  readonly hasMore = computed(() => !!this.current()?.nextCursor);
  readonly loading = computed(() => this.busy() > 0);

  constructor() {
    effect(() => {
      const scope = this.session.scope();
      untracked(() => {
        if (this.gallery().scope !== scope) this.gallery.set({ scope, items: null, nextCursor: null });
      });
    });
  }

  /** First page. Throws ArtworkError. */
  async load(): Promise<void> {
    const scope = this.requireScope();
    const page = await this.track(() => this.repo.listMine(null, PAGE_SIZE));
    if (this.session.scope() !== scope) return;
    this.gallery.set({ scope, items: page.items, nextCursor: page.nextCursor });
  }

  async loadMore(): Promise<void> {
    const scope = this.requireScope();
    const current = this.current();
    if (!current?.nextCursor || this.loading()) return;
    const page = await this.track(() => this.repo.listMine(current.nextCursor, PAGE_SIZE));
    if (this.session.scope() !== scope || this.gallery().scope !== scope) return;
    this.gallery.update((g) => ({
      scope,
      items: mergeById(g.items ?? [], page.items),
      nextCursor: page.nextCursor,
    }));
  }

  /**
   * Uploads with progress; unsubscribing cancels. The result joins the gallery only if the session is
   * still the one that started the upload.
   */
  upload(input: ArtworkUploadInput): Observable<ArtworkUploadEvent> {
    const scope = this.requireScope();
    return this.repo.upload(input).pipe(
      tap((event) => {
        if (event.type !== 'done' || this.session.scope() !== scope) return;
        this.gallery.update((g) =>
          g.scope === scope && g.items ? { ...g, items: mergeById([event.artwork], g.items) } : g,
        );
      }),
    );
  }

  /** One of the child's artworks: from the list, else from the API. Throws ArtworkError (not-found). */
  async get(id: string): Promise<Artwork> {
    const scope = this.requireScope();
    const listed = this.items().find((a) => a.id === id);
    if (listed) return listed;
    const api = await this.repo.getMine(id);
    if (this.session.scope() !== scope) throw new ArtworkError('session-expired');
    return toArtwork(api, artistOf(this.device.activeChild(), api.childId), 'own');
  }

  find(id: string): Artwork | undefined {
    return this.items().find((a) => a.id === id);
  }

  /**
   * Edits title, description or category. A shared (or pending) artwork goes back to waiting for the
   * parent: the server takes it out of Explore in the same step.
   */
  async update(id: string, changes: ArtworkChanges): Promise<Artwork> {
    const scope = this.requireScope();
    return this.replace(scope, await this.repo.updateMine(id, changes));
  }

  /** Asks the parent to share the artwork in Explore. Throws ArtworkError (rate-limited, blocked...). */
  async requestPublication(id: string): Promise<Artwork> {
    const scope = this.requireScope();
    return this.replace(scope, await this.repo.requestPublication(id));
  }

  /** Takes a pending request back (the artwork stays private). */
  async withdrawPublication(id: string): Promise<Artwork> {
    const scope = this.requireScope();
    return this.replace(scope, await this.repo.withdrawPublication(id));
  }

  /** Fresh copy from the server (e.g. after a conflict), replacing the listed one. */
  async refresh(id: string): Promise<Artwork> {
    const scope = this.requireScope();
    return this.replace(scope, await this.repo.getMine(id));
  }

  /** Applies a server answer, unless the session changed while it was on its way. */
  private replace(scope: string, api: ApiArtwork): Artwork {
    if (this.session.scope() !== scope) throw new ArtworkError('session-expired');
    this.gallery.update((g) =>
      g.scope === scope && g.items ? { ...g, items: g.items.map((a) => (a.id === api.id ? api : a)) } : g,
    );
    return toArtwork(api, artistOf(this.device.activeChild(), api.childId), 'own');
  }

  async remove(id: string): Promise<void> {
    const scope = this.requireScope();
    await this.repo.removeMine(id);
    this.images.forget(id);
    if (this.session.scope() !== scope) return;
    this.gallery.update((g) =>
      g.scope === scope && g.items ? { ...g, items: g.items.filter((a) => a.id !== id) } : g,
    );
  }

  private requireScope(): string {
    const scope = this.session.scope();
    if (!scope || this.session.audience() !== 'child') throw new ArtworkError('session-expired');
    return scope;
  }

  private async track<T>(work: () => Promise<T>): Promise<T> {
    this.busy.update((n) => n + 1);
    try {
      return await work();
    } finally {
      this.busy.update((n) => n - 1);
    }
  }
}

function mergeById(first: ApiArtwork[], second: ApiArtwork[]): ApiArtwork[] {
  const seen = new Set<string>();
  return [...first, ...second].filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)));
}
