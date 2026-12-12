import { Injectable, computed, inject, signal } from '@angular/core';

import { ageGroupById } from '../constants/catalog';
import { artworkStatus } from '../domain/artwork-status';
import { MOCK_ARTWORKS, MOCK_REACTIONS } from '../mocks/artworks.mock';
import type {
  Artwork,
  ArtworkCategoryId,
  ArtworkReaction,
  ArtworkReview,
  ModerationStatus,
  ReactionId,
} from '../models';

import { ChildrenStore } from './children.store';
import { readJson, writeJson } from './storage';

const LIKED_KEY = 'artworks.liked';
const SAVED_KEY = 'artworks.saved';
/** The family's own artworks (mock persistence until the API exists). */
const OWN_KEY = 'artworks.own';
/** Simulated network latency for the mock API. */
const MOCK_LATENCY_MS = 500;
/** Simulated time for the platform's content moderation of a new artwork. */
const MOCK_MODERATION_MS = 4000;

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
 * - A new artwork starts with both reviews pending: the parent's decision and platform content
 *   moderation are separate. It is public only when both pass (see artworkStatus()).
 * - Children can only send predefined positive reactions; there is no free-text comment.
 *
 * TODO: replace the mock with the artworks API (upload, moderation queue, parent approval).
 */
@Injectable({ providedIn: 'root' })
export class ArtworkStore {
  private readonly children = inject(ChildrenStore);

  private readonly items = signal<Artwork[]>([
    ...readJson<Artwork[]>(OWN_KEY, []),
    ...MOCK_ARTWORKS.map((a) => ({ ...a, artist: { ...a.artist } })),
  ]);
  private readonly reactionMap = signal<Record<string, ArtworkReaction[]>>(
    Object.fromEntries(Object.entries(MOCK_REACTIONS).map(([id, list]) => [id, [...list]])),
  );
  private readonly likedIds = signal<string[]>(readJson<string[]>(LIKED_KEY, []));
  private readonly savedIds = signal<string[]>(readJson<string[]>(SAVED_KEY, []));

  constructor() {
    for (const a of this.items()) if (a.review.moderation === 'pending') this.runMockModeration(a.id);
  }

  /** Every artwork, any status. Only for services that filter by ownership (parent review). */
  readonly all = this.items.asReadonly();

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

  /** The reactions the active child already sent on this artwork. */
  myReactions(id: string): readonly ReactionId[] {
    const name = this.children.activeChild()?.nickname;
    return this.reactionsFor(id)
      .filter((r) => r.childName === name)
      .map((r) => r.reactionId);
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
    const review: ArtworkReview = { parent: 'pending', moderation: 'pending' };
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
      status: artworkStatus(review),
      review,
      featured: false,
      createdAt: new Date().toISOString(),
    };
    this.items.update((list) => [artwork, ...list]);
    this.persistOwn();
    this.runMockModeration(artwork.id);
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
    this.reactionMap.update((map) => ({
      ...map,
      [id]: [entry, ...(map[id] ?? [])],
    }));
    return true;
  }

  // ---------- Reviews (ParentReviewService / moderation pipeline) ----------

  /** Records the parent's decision. Ownership is checked by the caller (ParentReviewService). */
  applyParentDecision(id: string, decision: 'approved' | 'rejected', reason?: string): Artwork | undefined {
    return this.updateReview(id, (review) => ({
      ...review,
      parent: decision,
      rejectionReason: decision === 'rejected' ? reason?.trim() : undefined,
      parentReviewedAt: new Date().toISOString(),
    }));
  }

  /** Platform content moderation result (server-side once the API exists). */
  applyModeration(id: string, moderation: ModerationStatus): Artwork | undefined {
    return this.updateReview(id, (review) => ({ ...review, moderation }));
  }

  /** Adds already-created artworks (mock data for the parent's children). */
  importArtworks(artworks: readonly Artwork[]): void {
    const ids = new Set(this.items().map((a) => a.id));
    this.items.update((list) => [...artworks.filter((a) => !ids.has(a.id)), ...list]);
    this.persistOwn();
  }

  private updateReview(id: string, change: (review: ArtworkReview) => ArtworkReview): Artwork | undefined {
    let updated: Artwork | undefined;
    this.items.update((list) =>
      list.map((a) => {
        if (a.id !== id) return a;
        const review = change(a.review);
        updated = { ...a, review, status: artworkStatus(review) };
        return updated;
      }),
    );
    this.persistOwn();
    return updated;
  }

  /** TODO: remove once artworks come from the API. Camera blob URLs (web) do not survive a reload. */
  private persistOwn(): void {
    writeJson(
      OWN_KEY,
      this.items().filter((a) => a.artist.childId !== null),
    );
  }

  /** TODO: the server runs moderation (automatic checks + human review) and pushes the result. */
  private runMockModeration(id: string): void {
    setTimeout(() => this.applyModeration(id, 'passed'), MOCK_MODERATION_MS);
  }

  private canView(artwork: Artwork): boolean {
    if (artwork.status === 'approved') return true;
    const childId = this.children.activeChild()?.id;
    return !!childId && artwork.artist.childId === childId;
  }
}
