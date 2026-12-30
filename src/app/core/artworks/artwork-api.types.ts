/** Shapes of the NestJS artwork, publication and Explore API (/v1). */
import type {
  ArtworkPublication,
  AvatarId,
  PublicationState,
  ReactionId,
  RejectionReasonId,
  ReportReasonId,
} from '../models';

export type ApiArtworkCategory = 'drawing' | 'coloring' | 'stories';

export interface ApiImageInfo {
  width: number;
  height: number;
  bytes: number;
  mimeType: string;
}

export type ApiPublication = ArtworkPublication;

export interface ApiReactionCounts {
  counts: Partial<Record<ReactionId, number>>;
  total: number;
}

/** One of the family's own artworks (child: their own; parent: their children's). */
export interface ApiArtwork {
  id: string;
  childId: string;
  title: string;
  description: string;
  category: ApiArtworkCategory;
  image: ApiImageInfo;
  thumbnail: ApiImageInfo;
  publication: ApiPublication;
  reactions: ApiReactionCounts;
  createdAt: string;
  updatedAt: string;
}

export interface ApiArtworkPage {
  items: ApiArtwork[];
  nextCursor: string | null;
}

export interface ApiArtworkUsage {
  usedBytes: number;
  limitBytes: number;
  maxArtworksPerChild: number;
  children: { childId: string; artworksCount: number; bytes: number }[];
}

export interface ApiExploreReactions extends ApiReactionCounts {
  mine: ReactionId[];
}

/** A published artwork as other children see it: nickname and avatar only (no ids, no ages). */
export interface ApiExploreArtwork {
  id: string;
  title: string;
  description: string;
  category: ApiArtworkCategory;
  artist: { nickname: string; avatarId: AvatarId };
  publishedAt: string;
  image: { width: number; height: number };
  thumbnail: { width: number; height: number };
  reactions: ApiExploreReactions;
  isMine: boolean;
}

export interface ApiExplorePage {
  items: ApiExploreArtwork[];
  nextCursor: string | null;
}

export interface ApiPublicationEvent {
  action: string;
  from: PublicationState;
  to: PublicationState;
  actor: 'child' | 'parent' | 'operator';
  reason: RejectionReasonId | null;
  contentVersion: number;
  revision: number;
  noticeVersion: number | null;
  at: string;
}

export interface ApiPublicationSummary {
  children: { childId: string; states: Partial<Record<PublicationState, number>>; reactionsReceived: number }[];
}

export interface ApiReportResult {
  created: boolean;
  hidden: boolean;
}

/** An artist one of the parent's children hid (never the artist's id). */
export interface ApiBlockedArtist {
  /** Id of the block itself. */
  id: string;
  /** The parent's own child who hid the artist. */
  childId: string;
  artist: { nickname: string; avatarId: string };
  blockedAt: string;
}

export type { ReportReasonId };
