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
  RejectionReasonId,
  ReportReasonId,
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

/** Predefined rejection reasons: what the parent picks, and the kind words the child reads. */
export const REJECTION_REASONS: readonly { id: RejectionReasonId; label: string; forChild: string }[] = [
  {
    id: 'unclear_image',
    label: 'الصورة غير واضحة',
    forChild: 'الصورة غير واضحة، جرّب تصويرها مرة أخرى في مكان فيه نور.',
  },
  {
    id: 'personal_info',
    label: 'فيها معلومات شخصية',
    forChild: 'فيها اسم أو معلومة شخصية، ارسمها من غيرها لتبقى في أمان.',
  },
  { id: 'not_suitable', label: 'غير مناسبة للنشر', forChild: 'هذه الرسمة غير مناسبة للنشر، شارك رسمة أخرى.' },
  { id: 'needs_finishing', label: 'تحتاج إلى إكمال', forChild: 'رسمتك جميلة! أكملها ثم اطلب نشرها مرة أخرى.' },
];

export function rejectionReasonById(id: RejectionReasonId): (typeof REJECTION_REASONS)[number] {
  return REJECTION_REASONS.find((r) => r.id === id) ?? REJECTION_REASONS[0];
}

/** Why a child reports a shared artwork (predefined: children never type free text). */
export const REPORT_REASONS: readonly { id: ReportReasonId; label: string }[] = [
  { id: 'inappropriate', label: 'غير لائقة' },
  { id: 'personal_info', label: 'فيها معلومات شخصية' },
  { id: 'scary', label: 'مخيفة' },
  { id: 'not_artwork', label: 'ليست رسمة' },
  { id: 'other', label: 'سبب آخر' },
];

/**
 * The privacy notice the parent accepts before publishing. The server records the version; change it
 * together with PUBLICATION_NOTICE_VERSION on the server when the text changes.
 */
export const PUBLICATION_NOTICE = {
  version: 1,
  title: 'قبل النشر: تأكد من الخصوصية',
  intro:
    'ستظهر الرسمة لكل الأطفال في التطبيق باسم طفلك المستعار وصورته الرمزية فقط. تأكد أن الصورة والعنوان والوصف لا تحتوي على:',
  items: [
    'صور شخصية أو وجوه حقيقية',
    'الاسم الحقيقي الكامل',
    'أرقام هواتف',
    'عنوان المنزل',
    'اسم المدرسة',
    'أي معلومات أخرى تدل على هوية طفلك أو مكانه',
  ],
  checkbox: 'راجعت الصورة والعنوان والوصف، ولا تحتوي على أي معلومات شخصية',
  revocation:
    'يمكنك إيقاف النشر في أي وقت، فتختفي الرسمة من الاستكشاف فورًا. لكن لا يمكن حذف ما سبق أن ظهر على أجهزة أخرى.',
} as const;
