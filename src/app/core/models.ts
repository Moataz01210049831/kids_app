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

/**
 * Public status, derived from the two independent reviews below (see artworkStatus()):
 * approved only when the parent approved it AND platform moderation passed it.
 */
export type ArtworkStatus = 'pending_review' | 'approved' | 'rejected';

/** The parent's decision on their own child's artwork. */
export type ParentDecision = 'pending' | 'approved' | 'rejected';

/** Platform content moderation, run separately from the parent's approval. */
export type ModerationStatus = 'pending' | 'passed' | 'flagged';

export interface ArtworkReview {
  parent: ParentDecision;
  moderation: ModerationStatus;
  /** Shown to the child when the parent rejects the artwork. */
  rejectionReason?: string;
  parentReviewedAt?: string;
}

export interface ArtworkCategory {
  id: ArtworkCategoryId;
  label: string;
  /** Ionicon name. */
  icon: string;
}

export interface ArtworkArtist {
  /** Owning child profile id; null for other children's (mock) work. */
  childId: string | null;
  name: string;
  /** Age group label shown on cards, e.g. "8 سنوات". */
  age: string;
  avatarId: AvatarId;
}

/** 'private': the child's own artwork from the API (visible to the child and their parent only). */
export type ArtworkVisibility = 'private' | 'public';

export interface Artwork {
  id: string;
  title: string;
  description: string;
  category: ArtworkCategoryId;
  /**
   * Bundled showcase image (assets/...). Empty for private artworks: their images are only ever loaded
   * with the session's token (see ArtworkImageComponent), never through a URL.
   */
  imageUrl: string;
  /** Set for artworks from the API; showcase (sample) artworks have none. */
  visibility?: ArtworkVisibility;
  /** Stored image size (API artworks). */
  image?: { width: number; height: number };
  artist: ArtworkArtist;
  likes: number;
  /** Derived from `review` (see artworkStatus()); never set directly. */
  status: ArtworkStatus;
  review: ArtworkReview;
  featured: boolean;
  createdAt: string;
}

/** Predefined positive reactions. Children can't type free text, which keeps the space safe. */
export type ReactionId = 'love' | 'colors' | 'star' | 'artist' | 'wow' | 'keep-going';

export interface Reaction {
  id: ReactionId;
  label: string;
  emoji: string;
}

export interface ArtworkReaction {
  id: string;
  reactionId: ReactionId;
  childName: string;
  avatarId: AvatarId;
  createdAt: string;
}

export type ArtworkSort = 'latest' | 'popular' | 'featured';

// ---------- Parent area ----------

export type ChildNotificationKind = 'artwork-approved' | 'artwork-rejected';

/** Message shown to a child (bell in the child area). */
export interface ChildNotification {
  id: string;
  childId: string;
  kind: ChildNotificationKind;
  artworkId: string;
  artworkTitle: string;
  /** Rejection reason written by the parent (rejections only). */
  reason?: string;
  createdAt: string;
  read: boolean;
}

export type ReviewFilter = 'pending' | 'approved' | 'rejected';

export interface ParentStats {
  pending: number;
  published: number;
  badges: number;
}
