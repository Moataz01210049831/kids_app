import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import type {
  ApiArtwork,
  ApiArtworkPage,
  ApiArtworkUsage,
  ApiBlockedArtist,
  ApiExploreArtwork,
  ApiExplorePage,
  ApiExploreReactions,
  ApiPublicationEvent,
  ApiPublicationSummary,
  ApiReportResult,
} from '../artworks/artwork-api.types';
import type { AvatarId, PublicationState, ReactionId, RejectionReasonId, ReportReasonId } from '../models';
import {
  ArtworkError,
  type ArtworkAudience,
  type ArtworkChanges,
  type ArtworkImageVariant,
  type ArtworkRepository,
  type ArtworkUploadEvent,
  type ArtworkUploadInput,
  type ExploreQuery,
  type PublicationDecision,
} from '../repositories/artwork.repository';

import { MockAuthRepository } from './mock-auth.repository';

interface Stored extends ApiArtwork {
  parentId: string;
  clientUploadId: string;
  /** Explore shows the artist's nickname and avatar only. */
  artist: { nickname: string; avatarId: AvatarId };
  /** childId → reaction types (the server's reaction records). */
  reactionsBy: Map<string, Set<ReactionId>>;
}

/**
 * In-memory artworks backend for unit tests only (registered in src/test-providers.ts). Mirrors the
 * server's rules: a child sees only their own artworks, a parent only their children's, anything else
 * is not-found; an upload retried with the same clientUploadId returns the first one; publication
 * decisions must name the current revision and content version; Explore only returns published
 * artworks.
 */
@Injectable()
export class MockArtworkRepository implements ArtworkRepository {
  private readonly auth = inject(MockAuthRepository);
  private readonly items: Stored[] = [];
  private readonly hidden = new Map<string, Set<string>>();
  /** Artists hidden by a child (the server's artist_blocks). */
  private readonly blocks: { id: string; parentId: string; childId: string; artistChildId: string; at: string }[] = [];
  private seq = 0;
  /** Set by a test to make the next calls fail. */
  failWith: ArtworkError | null = null;
  readonly imageRequests: string[] = [];
  readonly reports: { artworkId: string; reason: ReportReasonId }[] = [];
  readonly artistReports: { artworkId: string; reason: ReportReasonId }[] = [];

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
    const p = artwork.publication;
    p.contentVersion += 1;
    p.revision += 1;
    if (p.state === 'published' || p.state === 'pending') p.state = 'pending';
    return strip(artwork);
  }

  async removeMine(id: string): Promise<void> {
    this.drop(this.mine(id));
  }

  async requestPublication(id: string): Promise<ApiArtwork> {
    const artwork = this.mine(id);
    const p = artwork.publication;
    if (p.blocked) throw new ArtworkError('blocked');
    if (!['private', 'rejected', 'unpublished'].includes(p.state)) throw new ArtworkError('invalid-state');
    this.transition(artwork, 'pending', { requestedAt: now(), rejectionReason: null });
    return strip(artwork);
  }

  async withdrawPublication(id: string): Promise<ApiArtwork> {
    const artwork = this.mine(id);
    if (artwork.publication.state !== 'pending') throw new ArtworkError('invalid-state');
    this.transition(artwork, 'private', {});
    return strip(artwork);
  }

  async listForParent(
    options: { childId?: string; state?: PublicationState; cursor?: string | null; limit?: number } = {},
  ): Promise<ApiArtworkPage> {
    this.fail();
    const parentId = this.parent();
    return paginate(
      this.items.filter(
        (a) =>
          a.parentId === parentId &&
          (!options.childId || a.childId === options.childId) &&
          (!options.state || a.publication.state === options.state),
      ),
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

  async approve(id: string, decision: PublicationDecision, noticeVersion: number): Promise<ApiArtwork> {
    if (noticeVersion !== 1) throw new ArtworkError('notice-outdated');
    const artwork = this.decide(id, decision);
    this.transition(artwork, 'published', { decidedAt: now(), publishedAt: now() });
    return strip(artwork);
  }

  async reject(id: string, decision: PublicationDecision, reason: RejectionReasonId): Promise<ApiArtwork> {
    const artwork = this.decide(id, decision);
    this.transition(artwork, 'rejected', { decidedAt: now(), rejectionReason: reason });
    return strip(artwork);
  }

  async unpublish(id: string): Promise<ApiArtwork> {
    const artwork = this.parents(id);
    if (artwork.publication.state !== 'published') throw new ArtworkError('invalid-state');
    this.transition(artwork, 'unpublished', { unpublishedAt: now(), unpublishedBy: 'parent' });
    return strip(artwork);
  }

  async history(id: string): Promise<ApiPublicationEvent[]> {
    this.parents(id);
    return [];
  }

  async publicationSummary(): Promise<ApiPublicationSummary> {
    this.fail();
    const parentId = this.parent();
    const byChild = new Map<string, ApiPublicationSummary['children'][number]>();
    for (const a of this.items.filter((x) => x.parentId === parentId)) {
      const entry = byChild.get(a.childId) ?? { childId: a.childId, states: {}, reactionsReceived: 0 };
      entry.states[a.publication.state] = (entry.states[a.publication.state] ?? 0) + 1;
      if (a.publication.state === 'published') entry.reactionsReceived += a.reactions.total;
      byChild.set(a.childId, entry);
    }
    return { children: [...byChild.values()] };
  }

  async explore(query: ExploreQuery): Promise<ApiExplorePage> {
    this.fail();
    const { childId } = this.child();
    const hidden = this.hidden.get(childId) ?? new Set<string>();
    const q = query.q?.trim().toLowerCase();
    let list = this.items.filter(
      (a) =>
        a.publication.state === 'published' &&
        !hidden.has(a.id) &&
        !this.isBlocked(childId, a.childId) &&
        (!query.category || a.category === query.category) &&
        (!q || a.title.toLowerCase().includes(q)),
    );
    list = [...list].sort((a, b) =>
      query.sort === 'popular'
        ? b.reactions.total - a.reactions.total ||
          (b.publication.publishedAt ?? '').localeCompare(a.publication.publishedAt ?? '')
        : (b.publication.publishedAt ?? '').localeCompare(a.publication.publishedAt ?? ''),
    );
    const start = query.cursor ? Number(query.cursor) : 0;
    const limit = query.limit ?? 20;
    const slice = list.slice(start, start + limit);
    return {
      items: slice.map((a) => this.shared(a, childId)),
      nextCursor: start + limit < list.length ? String(start + limit) : null,
    };
  }

  async exploreDetails(id: string): Promise<ApiExploreArtwork> {
    const { childId } = this.child();
    return this.shared(this.published(id), childId);
  }

  async react(id: string, reaction: ReactionId): Promise<ApiExploreReactions> {
    const { childId } = this.child();
    const artwork = this.published(id);
    if (artwork.childId === childId) throw new ArtworkError('own-artwork');
    const set = artwork.reactionsBy.get(childId) ?? new Set<ReactionId>();
    set.add(reaction);
    artwork.reactionsBy.set(childId, set);
    recount(artwork);
    return this.shared(artwork, childId).reactions;
  }

  async unreact(id: string, reaction: ReactionId): Promise<ApiExploreReactions> {
    const { childId } = this.child();
    const artwork = this.published(id);
    artwork.reactionsBy.get(childId)?.delete(reaction);
    recount(artwork);
    return this.shared(artwork, childId).reactions;
  }

  async report(id: string, reason: ReportReasonId): Promise<ApiReportResult> {
    const { childId } = this.child();
    const artwork = this.published(id);
    if (artwork.childId === childId) throw new ArtworkError('own-artwork');
    this.reports.push({ artworkId: id, reason });
    await this.hide(id);
    return { created: true, hidden: true };
  }

  async hide(id: string): Promise<void> {
    const { childId } = this.child();
    this.published(id);
    const set = this.hidden.get(childId) ?? new Set<string>();
    set.add(id);
    this.hidden.set(childId, set);
  }

  async reportArtist(id: string, reason: ReportReasonId): Promise<ApiReportResult> {
    const artwork = this.published(id);
    if (artwork.childId === this.child().childId) throw new ArtworkError('own-artwork');
    this.artistReports.push({ artworkId: id, reason });
    await this.hideArtist(id);
    return { created: true, hidden: true };
  }

  async hideArtist(id: string): Promise<void> {
    const { parentId, childId } = this.child();
    const artwork = this.published(id);
    if (artwork.childId === childId) throw new ArtworkError('own-artwork');
    if (this.isBlocked(childId, artwork.childId)) return;
    this.blocks.push({
      id: `block-${++this.seq}`,
      parentId,
      childId,
      artistChildId: artwork.childId,
      at: new Date().toISOString(),
    });
  }

  async blockedArtists(): Promise<ApiBlockedArtist[]> {
    this.fail();
    const parentId = this.parent();
    return this.blocks
      .filter((b) => b.parentId === parentId)
      .map((b) => {
        const artist = this.items.find((a) => a.childId === b.artistChildId)?.artist;
        return {
          id: b.id,
          childId: b.childId,
          artist: { nickname: artist?.nickname ?? '', avatarId: artist?.avatarId ?? 'boy-1' },
          blockedAt: b.at,
        };
      });
  }

  async unblockArtist(blockId: string): Promise<void> {
    this.fail();
    const parentId = this.parent();
    const index = this.blocks.findIndex((b) => b.id === blockId && b.parentId === parentId);
    if (index < 0) throw new ArtworkError('not-found');
    this.blocks.splice(index, 1);
  }

  private isBlocked(viewerChildId: string, artistChildId: string): boolean {
    return this.blocks.some((b) => b.childId === viewerChildId && b.artistChildId === artistChildId);
  }

  async fetchImage(audience: ArtworkAudience, id: string, variant: ArtworkImageVariant): Promise<Blob> {
    this.imageRequests.push(`${audience}:${variant}:${id}`);
    if (audience === 'child') this.mine(id);
    else if (audience === 'explore') this.published(id);
    else this.parents(id);
    return new Blob([`${variant}:${id}`], { type: 'image/webp' });
  }

  /** All stored artworks, as the server would see them (test assertions only). */
  get all(): readonly Stored[] {
    return this.items;
  }

  /**
   * Test helper: a published artwork of another family's child, as if it had been uploaded and
   * approved there.
   */
  seedPublished(input: {
    title: string;
    nickname?: string;
    total?: number;
    publishedAt?: string;
    /** Same value = same artist (child) of the same other family. */
    artist?: string;
  }): string {
    const key = input.artist ?? String(this.seq);
    const artwork = this.create(`other-parent-${key}`, `other-child-${key}`, {
      title: input.title,
      description: '',
      category: 'drawing',
      clientUploadId: `seed-${this.seq}`,
      image: new Blob(['x']),
    });
    artwork.artist = { nickname: input.nickname ?? 'فنان', avatarId: 'cat' };
    artwork.publication.state = 'published';
    artwork.publication.publishedAt = input.publishedAt ?? artwork.createdAt;
    for (let i = 0; i < (input.total ?? 0); i++) artwork.reactionsBy.set(`fan-${i}`, new Set(['love']));
    recount(artwork);
    return artwork.id;
  }

  /** Test helper: the server-side change of a parent or operator elsewhere. */
  setState(id: string, state: PublicationState): void {
    const artwork = this.items.find((a) => a.id === id);
    if (!artwork) throw new Error('unknown artwork');
    this.transition(artwork, state, state === 'published' ? { publishedAt: now() } : {});
  }

  private create(parentId: string, childId: string, input: ArtworkUploadInput): Stored {
    const created = new Date(Date.UTC(2026, 0, 1, 0, 0, this.seq)).toISOString();
    const child = this.auth.activeChild();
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
      publication: {
        state: 'private',
        revision: 0,
        contentVersion: 1,
        requestedAt: null,
        decidedAt: null,
        publishedAt: null,
        unpublishedAt: null,
        rejectionReason: null,
        unpublishedBy: null,
        blocked: false,
      },
      reactions: { counts: {}, total: 0 },
      artist: { nickname: child?.nickname ?? '', avatarId: child?.avatarId ?? 'boy' },
      reactionsBy: new Map(),
      createdAt: created,
      updatedAt: created,
    };
    this.items.unshift(artwork);
    return artwork;
  }

  private transition(artwork: Stored, to: PublicationState, set: Partial<ApiArtwork['publication']>): void {
    Object.assign(artwork.publication, set, { state: to, revision: artwork.publication.revision + 1 });
  }

  private decide(id: string, decision: PublicationDecision): Stored {
    const artwork = this.parents(id);
    const p = artwork.publication;
    if (p.blocked) throw new ArtworkError('blocked');
    if (p.state !== 'pending') throw new ArtworkError('invalid-state');
    if (p.contentVersion !== decision.contentVersion) throw new ArtworkError('content-changed');
    if (p.revision !== decision.revision) throw new ArtworkError('stale-decision');
    return artwork;
  }

  private shared(artwork: Stored, viewerChildId: string): ApiExploreArtwork {
    return {
      id: artwork.id,
      title: artwork.title,
      description: artwork.description,
      category: artwork.category,
      artist: { ...artwork.artist },
      publishedAt: artwork.publication.publishedAt ?? artwork.createdAt,
      image: { width: artwork.image.width, height: artwork.image.height },
      thumbnail: { width: artwork.thumbnail.width, height: artwork.thumbnail.height },
      reactions: {
        counts: { ...artwork.reactions.counts },
        total: artwork.reactions.total,
        mine: [...(artwork.reactionsBy.get(viewerChildId) ?? [])],
      },
      isMine: artwork.childId === viewerChildId,
    };
  }

  private published(id: string): Stored {
    this.fail();
    const artwork = this.items.find((a) => a.id === id && a.publication.state === 'published');
    if (!artwork) throw new ArtworkError('not-found');
    // Like the server: an artist the viewing child hid is not shared with them.
    const viewer = this.auth.mode() === 'child' ? this.auth.activeChild()?.id : undefined;
    if (viewer && this.isBlocked(viewer, artwork.childId)) throw new ArtworkError('not-found');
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

const now = () => new Date().toISOString();

function recount(artwork: Stored): void {
  const counts: Partial<Record<ReactionId, number>> = {};
  let total = 0;
  for (const set of artwork.reactionsBy.values()) {
    for (const type of set) {
      counts[type] = (counts[type] ?? 0) + 1;
      total += 1;
    }
  }
  artwork.reactions = { counts, total };
}

function strip(stored: Stored): ApiArtwork {
  const { parentId: _parent, clientUploadId: _upload, artist: _artist, reactionsBy: _reactions, ...artwork } = stored;
  return {
    ...artwork,
    image: { ...artwork.image },
    thumbnail: { ...artwork.thumbnail },
    publication: { ...artwork.publication },
    reactions: { counts: { ...artwork.reactions.counts }, total: artwork.reactions.total },
  };
}

function paginate(items: Stored[], cursor: string | null | undefined, limit: number): ApiArtworkPage {
  const start = cursor ? Number(cursor) : 0;
  const slice = items.slice(start, start + limit);
  const next = start + limit < items.length ? String(start + limit) : null;
  return { items: slice.map(strip), nextCursor: next };
}
