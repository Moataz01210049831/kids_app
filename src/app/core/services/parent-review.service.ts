import { Injectable, computed, inject } from '@angular/core';

import { ageGroupById } from '../constants/catalog';
import { artworkStatus } from '../domain/artwork-status';
import type { Artwork, ArtworkReview, ChildProfile, ParentStats, ReviewFilter } from '../models';
import { ArtworkStore } from '../state/artwork.store';
import { ChildrenStore } from '../state/children.store';
import { NotificationsStore } from '../state/notifications.store';

/** Simulated network latency for the mock API. */
const MOCK_LATENCY_MS = 450;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class NotOwnArtworkError extends Error {
  constructor() {
    super('not-own-artwork');
  }
}

export interface ChildSummary {
  child: ChildProfile;
  published: number;
  pending: number;
  reactions: number;
}

/**
 * Parent review of their own children's artworks (business rules live here, not in pages).
 * - Only artworks of the signed-in parent's children are listed or changed.
 * - The parent's decision is stored separately from platform moderation; an approved artwork
 *   becomes public only after moderation passes too.
 * - The child is notified of every decision.
 * TODO: swap the mock for HttpClient calls (see API_ENDPOINTS).
 */
@Injectable({ providedIn: 'root' })
export class ParentReviewService {
  private readonly artworks = inject(ArtworkStore);
  private readonly children = inject(ChildrenStore);
  private readonly notifications = inject(NotificationsStore);
  private demoSeeded = false;

  private readonly ownChildIds = computed(() => new Set(this.children.children().map((c) => c.id)));

  /** The parent's children's artworks, newest first. */
  readonly ownArtworks = computed(() =>
    this.artworks
      .all()
      .filter((a) => a.artist.childId !== null && this.ownChildIds().has(a.artist.childId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  );

  readonly pending = computed(() => this.ownArtworks().filter((a) => a.review.parent === 'pending'));
  /** Approved by the parent (published, or still in platform moderation). */
  readonly approved = computed(() =>
    this.ownArtworks().filter((a) => a.review.parent === 'approved' && a.review.moderation !== 'flagged'),
  );
  readonly rejected = computed(() => this.ownArtworks().filter((a) => a.status === 'rejected'));

  readonly childSummaries = computed<ChildSummary[]>(() =>
    this.children.children().map((child) => {
      const mine = this.ownArtworks().filter((a) => a.artist.childId === child.id);
      return {
        child,
        published: mine.filter((a) => a.status === 'approved').length,
        pending: mine.filter((a) => a.review.parent === 'pending').length,
        reactions: mine.reduce((sum, a) => sum + this.artworks.reactionsFor(a.id).length, 0),
      };
    }),
  );

  readonly stats = computed<ParentStats>(() => ({
    pending: this.pending().length,
    published: this.ownArtworks().filter((a) => a.status === 'approved').length,
    badges: this.childSummaries().reduce((sum, s) => sum + badgesFor(s), 0),
  }));

  byFilter(filter: ReviewFilter): Artwork[] {
    return filter === 'pending' ? this.pending() : filter === 'approved' ? this.approved() : this.rejected();
  }

  /** Mock "GET /api/parent/artworks". */
  async load(): Promise<void> {
    await wait(MOCK_LATENCY_MS);
    this.seedDemoArtworks();
  }

  async approve(id: string): Promise<Artwork> {
    const artwork = this.assertOwn(id);
    await wait(MOCK_LATENCY_MS);
    const updated = this.artworks.applyParentDecision(artwork.id, 'approved');
    if (!updated) throw new NotOwnArtworkError();
    this.notifications.notify({
      childId: artwork.artist.childId ?? '',
      kind: 'artwork-approved',
      artworkId: artwork.id,
      artworkTitle: artwork.title,
    });
    return updated;
  }

  async reject(id: string, reason: string): Promise<Artwork> {
    const artwork = this.assertOwn(id);
    const trimmed = reason.trim();
    if (!trimmed) throw new Error('reason-required');
    await wait(MOCK_LATENCY_MS);
    const updated = this.artworks.applyParentDecision(artwork.id, 'rejected', trimmed);
    if (!updated) throw new NotOwnArtworkError();
    this.notifications.notify({
      childId: artwork.artist.childId ?? '',
      kind: 'artwork-rejected',
      artworkId: artwork.id,
      artworkTitle: artwork.title,
      reason: trimmed,
    });
    return updated;
  }

  private assertOwn(id: string): Artwork {
    const artwork = this.ownArtworks().find((a) => a.id === id);
    if (!artwork) throw new NotOwnArtworkError();
    return artwork;
  }

  /**
   * Mock only: gives the parent's children a few submissions so the review flow can be tried.
   * Remove once the API returns real data.
   */
  private seedDemoArtworks(): void {
    const kids = this.children.children();
    if (this.demoSeeded || kids.length === 0 || this.ownArtworks().length > 0) return;
    this.demoSeeded = true;

    const samples: { title: string; description: string; image: string; minutesAgo: number; review: ArtworkReview }[] =
      [
        {
          title: 'رحلة إلى الفضاء',
          description: 'صاروخي يطير بين النجوم والكواكب.',
          image: 'space-trip',
          minutesAgo: 10,
          review: { parent: 'pending', moderation: 'passed' },
        },
        {
          title: 'بيتي الجميل',
          description: 'بيتنا والشجرة الكبيرة والشمس.',
          image: 'garden-house',
          minutesAgo: 25,
          review: { parent: 'pending', moderation: 'pending' },
        },
        {
          title: 'قطتي اللطيفة',
          description: 'قطتي تلعب بين الزهور.',
          image: 'cute-cat',
          minutesAgo: 40,
          review: { parent: 'pending', moderation: 'passed' },
        },
        {
          title: 'غروب على البحر',
          description: 'الشمس تغرب والمركب يبحر.',
          image: 'sunset-sea',
          minutesAgo: 60 * 26,
          review: { parent: 'approved', moderation: 'passed' },
        },
      ];

    const now = Date.now();
    this.artworks.importArtworks(
      samples.map((sample, i) => {
        const child = kids[i % kids.length];
        return {
          id: `demo-${child.id}-${i}`,
          title: sample.title,
          description: sample.description,
          category: 'drawing',
          imageUrl: `assets/images/artworks/${sample.image}.jpg`,
          artist: {
            childId: child.id,
            name: child.nickname,
            age: ageGroupById(child.ageGroup).short,
            avatarId: child.avatarId,
          },
          likes: sample.review.parent === 'approved' ? 12 : 0,
          status: artworkStatus(sample.review),
          review: sample.review,
          featured: false,
          createdAt: new Date(now - sample.minutesAgo * 60_000).toISOString(),
        } satisfies Artwork;
      }),
    );
  }
}

/** Mock achievements: first published artwork, 3 published, and 5 reactions received. */
function badgesFor(summary: ChildSummary): number {
  return (summary.published >= 1 ? 1 : 0) + (summary.published >= 3 ? 1 : 0) + (summary.reactions >= 5 ? 1 : 0);
}
