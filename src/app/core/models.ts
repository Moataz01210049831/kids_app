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

export interface ChildProfile {
  id: string;
  nickname: string;
  ageGroup: AgeGroupId;
  avatarId: AvatarId;
  interests: InterestId[];
  createdAt: string;
}

// ---------- Artworks ----------

/** Artwork categories reuse the interest ids (الرسم / التلوين / القصص). */
export type ArtworkCategoryId = InterestId;

/**
 * Moderation lifecycle. Nothing is public until a parent approves it AND it passes content moderation:
 * pending_review → approved | rejected.
 */
export type ArtworkStatus = 'pending_review' | 'approved' | 'rejected';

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

export interface Artwork {
  id: string;
  title: string;
  description: string;
  category: ArtworkCategoryId;
  imageUrl: string;
  artist: ArtworkArtist;
  likes: number;
  status: ArtworkStatus;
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
