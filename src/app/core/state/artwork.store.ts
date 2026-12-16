import { Injectable, computed, inject, signal } from '@angular/core';

import { MOCK_ARTWORKS, MOCK_REACTIONS } from '../mocks/artworks.mock';
import type { Artwork, ArtworkReaction, ReactionId } from '../models';

import { ChildrenStore } from './children.store';
import { readJson, writeJson } from './storage';

const LIKED_KEY = 'artworks.liked';
const SAVED_KEY = 'artworks.saved';
/** Simulated network latency for the sample feed. */
const MOCK_LATENCY_MS = 300;

export class ArtworkNotFoundError extends Error {
  constructor() {
    super('artwork-not-found');
  }
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The showcase: bundled sample artworks (assets/images/artworks) for the Home and Explore screens,
 * with likes, saves and the predefined reactions kept on this device.
 *
 * Public publishing is not part of this phase, so the showcase never contains a real child's artwork:
 * the family's own artworks live in MyArtworksStore (child) and ParentReviewService (parent), from the
 * API. Children can only send predefined positive reactions; there is no free-text comment.
 */
@Injectable({ providedIn: 'root' })
export class ArtworkStore {
  private readonly children = inject(ChildrenStore);

  private readonly items = signal<Artwork[]>(MOCK_ARTWORKS.map((a) => ({ ...a, artist: { ...a.artist } })));
  private readonly reactionMap = signal<Record<string, ArtworkReaction[]>>(
    Object.fromEntries(Object.entries(MOCK_REACTIONS).map(([id, list]) => [id, [...list]])),
  );
  private readonly likedIds = signal<string[]>(readJson<string[]>(LIKED_KEY, []));
  private readonly savedIds = signal<string[]>(readJson<string[]>(SAVED_KEY, []));

  readonly published = computed(() => this.items().filter((a) => a.status === 'approved'));
  readonly featured = computed(() => this.published().filter((a) => a.featured));

  // ---------- Reads (reactive) ----------

  find(id: string): Artwork | undefined {
    return this.items().find((a) => a.id === id);
  }

  isLiked(id: string): boolean {
    return this.likedIds().includes(id);
  }

  isSaved(id: string): boolean {
    return this.savedIds().includes(id);
  }

  reactionsFor(id: string): readonly ArtworkReaction[] {
    return this.reactionMap()[id] ?? [];
  }

  /** The reactions the active child already sent on this artwork. */
  myReactions(id: string): readonly ReactionId[] {
    const name = this.children.activeChild()?.nickname;
    return this.reactionsFor(id)
      .filter((r) => r.childName === name)
      .map((r) => r.reactionId);
  }

  // ---------- Sample feed ----------

  async fetchPublished(): Promise<Artwork[]> {
    await wait(MOCK_LATENCY_MS);
    return this.published();
  }

  /** A showcase artwork, or ArtworkNotFoundError. */
  async fetchById(id: string): Promise<Artwork> {
    await wait(MOCK_LATENCY_MS);
    const artwork = this.find(id);
    if (!artwork || artwork.status !== 'approved') throw new ArtworkNotFoundError();
    return artwork;
  }

  // ---------- Interactions (showcase only) ----------

  toggleLike(id: string): void {
    if (this.find(id)?.status !== 'approved') return;
    const liked = this.isLiked(id);
    this.likedIds.update((ids) => (liked ? ids.filter((x) => x !== id) : [...ids, id]));
    this.items.update((list) => list.map((a) => (a.id === id ? { ...a, likes: a.likes + (liked ? -1 : 1) } : a)));
    writeJson(LIKED_KEY, this.likedIds());
  }

  toggleSave(id: string): void {
    if (!this.find(id)) return;
    const saved = this.isSaved(id);
    this.savedIds.update((ids) => (saved ? ids.filter((x) => x !== id) : [...ids, id]));
    writeJson(SAVED_KEY, this.savedIds());
  }

  /**
   * Toggles one predefined reaction. A child can send several different reactions on the same
   * artwork, each one at most once; picking a sent one again takes it back.
   * Returns true if the reaction is now on, false if it was removed (or not allowed).
   */
  react(id: string, reactionId: ReactionId): boolean {
    const child = this.children.activeChild();
    if (!child || this.find(id)?.status !== 'approved') return false;
    const isMine = (r: ArtworkReaction) => r.childName === child.nickname && r.reactionId === reactionId;
    if (this.reactionsFor(id).some(isMine)) {
      this.reactionMap.update((map) => ({ ...map, [id]: (map[id] ?? []).filter((r) => !isMine(r)) }));
      return false;
    }
    const entry: ArtworkReaction = {
      id: crypto.randomUUID(),
      reactionId,
      childName: child.nickname,
      avatarId: child.avatarId,
      createdAt: new Date().toISOString(),
    };
    this.reactionMap.update((map) => ({ ...map, [id]: [entry, ...(map[id] ?? [])] }));
    return true;
  }
}
