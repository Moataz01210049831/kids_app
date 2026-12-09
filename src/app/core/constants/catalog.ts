import type {
  AgeGroup,
  AgeGroupId,
  ArtworkCategory,
  ArtworkCategoryId,
  Avatar,
  AvatarId,
  Interest,
  Reaction,
  ReactionId,
} from '../models';

// Listed in reading order (RTL): the first item shows on the right.
export const AVATARS: readonly Avatar[] = [
  { id: 'cat', label: 'قطة', src: 'assets/images/avatars/cat.jpg', tint: '#ffe7cc' },
  { id: 'girl-2', label: 'بنت بفيونكة', src: 'assets/images/avatars/girl-2.jpg', tint: '#f6d6f1' },
  { id: 'boy', label: 'ولد', src: 'assets/images/avatars/boy.jpg', tint: '#cfe5fb' },
  { id: 'girl-1', label: 'بنت', src: 'assets/images/avatars/girl-1.jpg', tint: '#e6d5fb' },
  { id: 'panda', label: 'باندا', src: 'assets/images/avatars/panda.jpg', tint: '#d9e8fb' },
];

export const DEFAULT_AVATAR: AvatarId = 'boy';

export const INTERESTS: readonly Interest[] = [
  { id: 'drawing', label: 'الرسم', emoji: '🖌️' },
  { id: 'coloring', label: 'التلوين', emoji: '🎨' },
  { id: 'stories', label: 'القصص', emoji: '📖' },
];

export const AGE_GROUPS: readonly AgeGroup[] = [
  { id: '4-6', label: 'من 4 إلى 6 سنوات', short: '4 - 6 سنوات' },
  { id: '7-9', label: 'من 7 إلى 9 سنوات', short: '7 - 9 سنوات' },
  { id: '10-12', label: 'من 10 إلى 12 سنة', short: '10 - 12 سنة' },
  { id: '13+', label: '13 سنة فأكثر', short: '13+ سنة' },
];

export function ageGroupById(id: AgeGroupId): AgeGroup {
  return AGE_GROUPS.find((g) => g.id === id) ?? AGE_GROUPS[0];
}

export function avatarById(id: AvatarId): Avatar {
  return AVATARS.find((a) => a.id === id) ?? AVATARS[0];
}

export const ARTWORK_CATEGORIES: readonly ArtworkCategory[] = [
  { id: 'drawing', label: 'الرسم', icon: 'brush-outline' },
  { id: 'coloring', label: 'التلوين', icon: 'color-palette-outline' },
  { id: 'stories', label: 'القصص', icon: 'book-outline' },
];

export function categoryById(id: ArtworkCategoryId): ArtworkCategory {
  return ARTWORK_CATEGORIES.find((c) => c.id === id) ?? ARTWORK_CATEGORIES[0];
}

/** The only messages children can send on an artwork (no free text). */
export const REACTIONS: readonly Reaction[] = [
  { id: 'love', label: 'أحببتها', emoji: '💜' },
  { id: 'colors', label: 'ألوان رائعة', emoji: '🌈' },
  { id: 'star', label: 'أحسنت', emoji: '⭐' },
  { id: 'artist', label: 'فنان مبدع', emoji: '🎨' },
  { id: 'wow', label: 'رائعة جدًا', emoji: '👏' },
  { id: 'keep-going', label: 'استمر', emoji: '🚀' },
];

export function reactionById(id: ReactionId): Reaction {
  return REACTIONS.find((r) => r.id === id) ?? REACTIONS[0];
}
