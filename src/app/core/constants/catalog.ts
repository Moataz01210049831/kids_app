import type { AgeGroup, AgeGroupId, Avatar, AvatarId, Interest } from '../models';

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
