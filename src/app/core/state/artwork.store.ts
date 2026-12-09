import { Injectable, computed, inject, signal } from '@angular/core';

import { ageGroupById } from '../constants/catalog';
import { MOCK_ARTWORKS, MOCK_REACTIONS } from '../mocks/artworks.mock';
import type { Artwork, ArtworkCategoryId, ArtworkReaction, ReactionId } from '../models';

import { ChildrenStore } from './children.store';
import { readJson, writeJson } from './storage';

const LIKED_KEY = 'artworks.liked';
const SAVED_KEY = 'artworks.saved';
/** Simulated network latency for the mock API. */
const MOCK_LATENCY_MS = 500;

export interface NewArtworkInput {
  title: string;
  description: string;
  category: ArtworkCategoryId;
  imageUrl: string;
}

export class ArtworkNotFoundError extends Error {
  constructor() {
    super('artwork-not-found');
  }
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Artworks, likes, saves and reactions, held in signals (mock backend).
 *
 * Safety rules enforced here:
 * - A new artwork is created as `pending_review`. Only `approved` artworks are public
 *   (a parent approves it and it passes content moderation; both are server-side once the API exists).
 * - Children can only send predefined positive reactions; there is no free-text comment.
 *
 * TODO: replace the mock with the artworks API (upload, moderation queue, parent approval).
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

  /** Everything other children can see. */
  readonly published = computed(() => this.items().filter((a) => a.status === 'approved'));
  readonly featured = computed(() => this.published().filter((a) => a.featured));
  /** The active child's own artworks, in every status. */
  readonly mine = computed(() => {
    const childId = this.children.activeChild()?.id;
    return childId ? this.items().filter((a) => a.artist.childId === childId) : [];
  });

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

  /** The reaction the active child already sent on this artwork, if any. */
  myReaction(id: string): ReactionId | null {
    const name = this.children.activeChild()?.nickname;
    return this.reactionsFor(id).find((r) => r.childName === name)?.reactionId ?? null;
  }

  // ---------- Mock API ----------

  /** Public feed (approved only). */
  async fetchPublished(): Promise<Artwork[]> {
    await wait(MOCK_LATENCY_MS);
    return this.published();
  }

  /** An approved artwork, or one of the active child's own (any status). */
  async fetchById(id: string): Promise<Artwork> {
    await wait(MOCK_LATENCY_MS);
    const artwork = this.find(id);
    if (!artwork || !this.canView(artwork)) throw new ArtworkNotFoundError();
    return artwork;
  }

  /** Sends a new artwork for review. It stays private until approved. */
  async submit(input: NewArtworkInput): Promise<Artwork> {
    const child = this.children.activeChild();
    if (!child) throw new Error('no-active-child');
    await wait(MOCK_LATENCY_MS * 2);
    const artwork: Artwork = {
      id: crypto.randomUUID(),
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category,
      imageUrl: input.imageUrl,
      artist: {
        childId: child.id,
        name: child.nickname,
        age: ageGroupById(child.ageGroup).short,
        avatarId: child.avatarId,
      },
      likes: 0,
      status: 'pending_review',
      featured: false,
      createdAt: new Date().toISOString(),
    };
    this.items.update((list) => [artwork, ...list]);
    return artwork;
  }

  // ---------- Interactions (approved artworks only) ----------

  toggleLike(id: string): void {
    if (this.find(id)?.status !== 'approved') return;
    const liked = this.isLiked(id);
    this.likedIds.update((ids) => (liked ? ids.filter((x) => x !== id) : [...ids, id]));
    this.items.update((list) => list.map((a) => (a.id === id ? { ...a, likes: a.likes + (liked ? -1 : 1) } : a)));
    writeJson(LIKED_KEY, this.likedIds());
  }

  toggleSave(id: string): void {
    const saved = this.isSaved(id);
    this.savedIds.update((ids) => (saved ? ids.filter((x) => x !== id) : [...ids, id]));
    writeJson(SAVED_KEY, this.savedIds());
  }

  /** One reaction per child per artwork; picking another one replaces it. */
  react(id: string, reactionId: ReactionId): void {
    const child = this.children.activeChild();
    if (!child || this.find(id)?.status !== 'approved') return;
    const entry: ArtworkReaction = {
      id: crypto.randomUUID(),
      reactionId,
      childName: child.nickname,
      avatarId: child.avatarId,
      createdAt: new Date().toISOString(),
    };
    this.reactionMap.update((map) => ({
      ...map,
      [id]: [entry, ...(map[id] ?? []).filter((r) => r.childName !== child.nickname)],
    }));
  }

  // ---------- Moderation (parent dashboard, server-side later) ----------

  /** TODO: call from the PIN-protected parent dashboard; the server also runs content moderation. */
  setStatus(id: string, status: 'approved' | 'rejected'): void {
    this.items.update((list) => list.map((a) => (a.id === id ? { ...a, status } : a)));
  }

  private canView(artwork: Artwork): boolean {
    if (artwork.status === 'approved') return true;
    const childId = this.children.activeChild()?.id;
    return !!childId && artwork.artist.childId === childId;
  }
}
