export interface ParentAccount {
  name: string;
  email: string;
}

export type AvatarId = 'cat' | 'girl-2' | 'boy' | 'girl-1' | 'panda';
export type InterestId = 'drawing' | 'coloring' | 'stories';
export type AgeGroupId = '4-6' | '7-9' | '10-12' | '13+';

export interface Avatar {
  id: AvatarId;
  label: string;
  src: string;
  /** Soft background colour behind the avatar (profile cards). */
  tint: string;
}

export interface Interest {
  id: InterestId;
  label: string;
  emoji: string;
}

export interface AgeGroup {
  id: AgeGroupId;
  label: string;
  /** Compact form for cards, e.g. "4 - 6 سنوات". */
  short: string;
}

export type ChildStatus = 'active' | 'inactive';

/**
 * A child profile as the app shows it. The backend is the source of truth; nothing is stored locally.
 * `nickname` is the profile's display name (the only name the app ever shows).
 */
export interface ChildProfile {
  id: string;
  nickname: string;
  /** Computed by the server from the date of birth; never stored on the device. */
  age: number;
  /** Derived from `age` (cards and artworks show the age group, not the exact age). */
  ageGroup: AgeGroupId;
  avatarId: AvatarId;
  interests: InterestId[];
  status: ChildStatus;
  /** 'YYYY-MM-DD'. Only present in the parent's own (unlocked) view. */
  dateOfBirth?: string;
}

/** Profile picker entry ("من يشاهد الآن؟"): never includes the date of birth. */
export interface ChildSummary {
  id: string;
  nickname: string;
  age: number;
  ageGroup: AgeGroupId;
  avatarId: AvatarId;
}

/** New or edited profile, as the parent fills it in. */
export interface ChildProfileInput {
  nickname: string;
  dateOfBirth: string;
  avatarId: AvatarId;
  interests: InterestId[];
}

// ---------- Artworks ----------

/** Artwork categories reuse the interest ids (الرسم / التلوين / القصص). */
export type ArtworkCategoryId = InterestId;

export interface ArtworkCategory {
  id: ArtworkCategoryId;
  label: string;
  /** Ionicon name. */
  icon: string;
}

/**
 * Where an artwork is in sharing: private → (child asks) pending → (parent approves) published.
 * The parent can also reject (rejected) or take a published artwork down (unpublished). Only the
 * server changes it; the app shows it.
 */
export type PublicationState = 'private' | 'pending' | 'published' | 'rejected' | 'unpublished';

/** Predefined reasons only: the child reads a kind, ready-made explanation (no free text). */
export type RejectionReasonId = 'unclear_image' | 'personal_info' | 'not_suitable' | 'needs_finishing';

/** Why a child reports a shared artwork (predefined; no free text). */
export type ReportReasonId = 'inappropriate' | 'personal_info' | 'scary' | 'not_artwork' | 'other';

export interface ArtworkPublication {
  state: PublicationState;
  /** Sent back with a parent decision; the server refuses decisions on an older revision. */
  revision: number;
  /** Increases with every edit of title, description or category. */
  contentVersion: number;
  requestedAt: string | null;
  decidedAt: string | null;
  publishedAt: string | null;
  unpublishedAt: string | null;
  rejectionReason: RejectionReasonId | null;
  unpublishedBy: 'parent' | 'operator' | null;
  /** Removed from Explore by the platform operator: it can't be shared again. */
  blocked: boolean;
}

/** Predefined positive reactions. Children can't type free text, which keeps the space safe. */
export type ReactionId = 'love' | 'colors' | 'star' | 'artist' | 'wow' | 'keep-going';

export interface Reaction {
  id: ReactionId;
  label: string;
  emoji: string;
}

/** Counts per reaction (never who sent them) and the ones the active child sent. */
export interface ArtworkReactions {
  counts: Partial<Record<ReactionId, number>>;
  total: number;
  mine: ReactionId[];
}

/**
 * Which API an artwork (and its image) comes from:
 * - own: the active child's own artwork (child session);
 * - family: one of the parent's children's artworks (parent session);
 * - explore: a published artwork as other children see it (child session).
 */
export type ArtworkSource = 'own' | 'family' | 'explore';

export interface ArtworkArtist {
  /** The child's id: only for the family's own artworks (never sent by Explore). */
  childId: string | null;
  /** The nickname chosen by the parent (the only name ever shown). */
  name: string;
  /** Age group label: only in the parent's own view, never in Explore. */
  age?: string;
  avatarId: AvatarId;
}

export interface Artwork {
  id: string;
  title: string;
  description: string;
  category: ArtworkCategoryId;
  source: ArtworkSource;
  /** Stored image size. Images are only ever loaded with the session's token (ArtworkImageComponent). */
  image: { width: number; height: number };
  artist: ArtworkArtist;
  /** The family's own artworks only (Explore artworks are published by definition). */
  publication: ArtworkPublication | null;
  reactions: ArtworkReactions;
  /** The active child's own artwork (also when it shows up in Explore). */
  isMine: boolean;
  createdAt: string;
  publishedAt: string | null;
}

export type ArtworkSort = 'recent' | 'popular';

// ---------- Notifications (local indicators only) ----------

export type ChildNotificationKind =
  'artwork-published' | 'artwork-rejected' | 'artwork-unpublished' | 'artwork-removed';

/** Derived on the device from the child's own artworks; nothing is pushed or stored on a server. */
export interface ChildNotification {
  id: string;
  kind: ChildNotificationKind;
  artworkId: string;
  artworkTitle: string;
  reason?: RejectionReasonId;
  createdAt: string;
  read: boolean;
}

// ---------- Parent area ----------

export interface ParentStats {
  /** Waiting for the parent's decision. */
  pending: number;
  published: number;
  /** Reactions received on what is published now. */
  reactions: number;
}
