import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type {
  ApiArtwork,
  ApiArtworkPage,
  ApiArtworkUsage,
  ApiExploreArtwork,
  ApiExplorePage,
  ApiExploreReactions,
  ApiPublicationEvent,
  ApiPublicationSummary,
  ApiBlockedArtist,
  ApiReportResult,
} from '../artworks/artwork-api.types';
import type {
  ArtworkCategoryId,
  ArtworkSort,
  PublicationState,
  ReactionId,
  RejectionReasonId,
  ReportReasonId,
} from '../models';

export type ArtworkImageVariant = 'image' | 'thumbnail';

/**
 * Which API the request goes to: the active child's own artworks, the parent's view of their
 * children's artworks, or Explore (published artworks, child session).
 */
export type ArtworkAudience = 'child' | 'parent' | 'explore';

export interface ArtworkUploadInput {
  title: string;
  description: string;
  category: ArtworkCategoryId;
  /** Generated once per artwork: a retry with the same id never creates a second artwork. */
  clientUploadId: string;
  image: Blob;
}

export type ArtworkUploadEvent =
  { type: 'progress'; loaded: number; total: number | null } | { type: 'done'; artwork: ApiArtwork };

export interface ExploreQuery {
  sort: ArtworkSort;
  category?: ArtworkCategoryId | null;
  /** Title search (server side). */
  q?: string;
  cursor?: string | null;
  limit?: number;
}

/** A parent decision names the revision and content version the parent saw. */
export interface PublicationDecision {
  revision: number;
  contentVersion: number;
}

export interface ArtworkChanges {
  title?: string;
  description?: string;
  category?: ArtworkCategoryId;
}

export type ArtworkErrorCode =
  | 'network'
  | 'session-expired'
  | 'parent-locked'
  | 'not-found'
  | 'invalid-input'
  | 'too-large'
  | 'unsupported-type'
  | 'corrupt'
  | 'dimensions'
  | 'quota-child'
  | 'quota-parent'
  | 'quota-storage'
  | 'child-unavailable'
  | 'busy'
  | 'unavailable'
  /** Publication: the artwork is not in a state that allows this (e.g. already decided). */
  | 'invalid-state'
  /** Publication: the child changed the artwork after the parent opened it. */
  | 'content-changed'
  /** Publication: a newer decision or request happened meanwhile. */
  | 'stale-decision'
  /** Publication: removed by the platform; it can't be shared again. */
  | 'blocked'
  | 'notice-outdated'
  /** The parent account has not accepted the current Terms of Use yet: sharing waits for it. */
  | 'terms-required'
  /** Too many publication requests in the last hour. */
  | 'rate-limited'
  | 'report-limit'
  /** Explore: too many hidden artworks or artists. */
  | 'hide-limit'
  | 'own-artwork'
  | 'unknown';

export class ArtworkError extends Error {
  constructor(readonly code: ArtworkErrorCode) {
    super(code);
  }
}

/**
 * Artworks on the server. Ownership is never sent: the server takes it from the session's token, so a
 * child only ever reaches their own artworks and a parent only their children's.
 */
export interface ArtworkRepository {
  /** Upload with progress; unsubscribing cancels it. Errors are ArtworkError. */
  upload(input: ArtworkUploadInput): Observable<ArtworkUploadEvent>;
  listMine(cursor?: string | null, limit?: number): Promise<ApiArtworkPage>;
  getMine(id: string): Promise<ApiArtwork>;
  updateMine(id: string, changes: ArtworkChanges): Promise<ApiArtwork>;
  removeMine(id: string): Promise<void>;

  /** The child asks to share an artwork (pending until the parent decides), or takes it back. */
  requestPublication(id: string): Promise<ApiArtwork>;
  withdrawPublication(id: string): Promise<ApiArtwork>;

  listForParent(options?: {
    childId?: string;
    state?: PublicationState;
    cursor?: string | null;
    limit?: number;
  }): Promise<ApiArtworkPage>;
  getForParent(id: string): Promise<ApiArtwork>;
  removeForParent(id: string): Promise<void>;
  usage(): Promise<ApiArtworkUsage>;
  /** Publishes now. The parent acknowledged the privacy notice of noticeVersion. */
  approve(id: string, decision: PublicationDecision, noticeVersion: number): Promise<ApiArtwork>;
  reject(id: string, decision: PublicationDecision, reason: RejectionReasonId): Promise<ApiArtwork>;
  unpublish(id: string): Promise<ApiArtwork>;
  history(id: string): Promise<ApiPublicationEvent[]>;
  publicationSummary(): Promise<ApiPublicationSummary>;

  /** Explore (child session): published artworks of all families. */
  explore(query: ExploreQuery): Promise<ApiExplorePage>;
  exploreDetails(id: string): Promise<ApiExploreArtwork>;
  react(id: string, reaction: ReactionId): Promise<ApiExploreReactions>;
  unreact(id: string, reaction: ReactionId): Promise<ApiExploreReactions>;
  report(id: string, reason: ReportReasonId): Promise<ApiReportResult>;
  hide(id: string): Promise<void>;
  /** Reports the artist of this artwork; all their artworks are hidden from this child too. */
  reportArtist(id: string, reason: ReportReasonId): Promise<ApiReportResult>;
  /** Hides every artwork of this artwork's artist from this child (only the parent can undo it). */
  hideArtist(id: string): Promise<void>;

  /** Parent: the artists their children hid, and showing one again. */
  blockedArtists(): Promise<ApiBlockedArtist[]>;
  unblockArtist(blockId: string): Promise<void>;

  /** The image bytes, fetched with the session's token (never a URL carrying a token). */
  fetchImage(audience: ArtworkAudience, id: string, variant: ArtworkImageVariant): Promise<Blob>;
}

export const ARTWORK_REPOSITORY = new InjectionToken<ArtworkRepository>('ArtworkRepository');
