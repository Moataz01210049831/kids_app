import type { AgeGroup, Avatar, AvatarId, Interest } from '../models';

// Listed in reading order (RTL): the first item shows on the right.
export const AVATARS: readonly Avatar[] = [
  { id: 'cat', label: 'قطة', src: 'assets/images/avatars/cat.jpg' },
  { id: 'girl-2', label: 'بنت بفيونكة', src: 'assets/images/avatars/girl-2.jpg' },
  { id: 'boy', label: 'ولد', src: 'assets/images/avatars/boy.jpg' },
  { id: 'girl-1', label: 'بنت', src: 'assets/images/avatars/girl-1.jpg' },
  { id: 'panda', label: 'باندا', src: 'assets/images/avatars/panda.jpg' },
];

export const DEFAULT_AVATAR: AvatarId = 'boy';

export const INTERESTS: readonly Interest[] = [
  { id: 'drawing', label: 'الرسم', emoji: '🖌️' },
  { id: 'coloring', label: 'التلوين', emoji: '🎨' },
  { id: 'stories', label: 'القصص', emoji: '📖' },
];

export const AGE_GROUPS: readonly AgeGroup[] = [
  { id: '4-6', label: 'من 4 إلى 6 سنوات' },
  { id: '7-9', label: 'من 7 إلى 9 سنوات' },
  { id: '10-12', label: 'من 10 إلى 12 سنة' },
  { id: '13+', label: '13 سنة فأكثر' },
];

export function avatarById(id: AvatarId): Avatar {
  return AVATARS.find((a) => a.id === id) ?? AVATARS[0];
}
