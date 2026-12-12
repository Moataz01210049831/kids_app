import type { Artwork, ArtworkReaction } from '../models';

// Mock content until the API exists. Images are local placeholders in assets/images/artworks.
// TODO: replace with the artworks API.

const IMG = 'assets/images/artworks';

export const MOCK_ARTWORKS: readonly Artwork[] = [
  {
    id: 'rainbow-house',
    title: 'بيتي الجميل',
    description: 'هذه رسمة لبيتي الذي أحبه، فيه حديقة جميلة وأشجار وكل عائلتي معي.',
    category: 'drawing',
    imageUrl: `${IMG}/rainbow-house.jpg`,
    artist: { childId: null, name: 'نجمة', age: '8 سنوات', avatarId: 'girl-2' },
    likes: 128,
    status: 'approved',
    review: { parent: 'approved', moderation: 'passed' },
    featured: true,
    createdAt: '2026-12-08T16:00:00.000Z',
  },
  {
    id: 'garden-house',
    title: 'بيتي الجميل',
    description: 'بيت صغير بجانب شجرة كبيرة والشمس تبتسم.',
    category: 'coloring',
    imageUrl: `${IMG}/garden-house.jpg`,
    artist: { childId: null, name: 'آدم', age: '8 سنوات', avatarId: 'boy' },
    likes: 238,
    status: 'approved',
    review: { parent: 'approved', moderation: 'passed' },
    featured: false,
    createdAt: '2026-12-08T10:00:00.000Z',
  },
  {
    id: 'sunset-sea',
    title: 'غروب على البحر',
    description: 'الشمس تغرب على البحر ومركب صغير يبحر بعيدًا.',
    category: 'coloring',
    imageUrl: `${IMG}/sunset-sea.jpg`,
    artist: { childId: null, name: 'ليان', age: '9 سنوات', avatarId: 'girl-2' },
    likes: 164,
    status: 'approved',
    review: { parent: 'approved', moderation: 'passed' },
    featured: false,
    createdAt: '2026-12-07T18:00:00.000Z',
  },
  {
    id: 'cute-cat',
    title: 'قطتي اللطيفة',
    description: 'قطتي تجلس في الحديقة بين الزهور.',
    category: 'drawing',
    imageUrl: `${IMG}/cute-cat.jpg`,
    artist: { childId: null, name: 'يوسف', age: '7 سنوات', avatarId: 'boy' },
    likes: 213,
    status: 'approved',
    review: { parent: 'approved', moderation: 'passed' },
    featured: false,
    createdAt: '2026-12-06T12:00:00.000Z',
  },
  {
    id: 'space-trip',
    title: 'رحلة إلى الفضاء',
    description: 'صاروخي ينطلق بين النجوم والكواكب.',
    category: 'stories',
    imageUrl: `${IMG}/space-trip.jpg`,
    artist: { childId: null, name: 'سلمى', age: '10 سنوات', avatarId: 'girl-1' },
    likes: 187,
    status: 'approved',
    review: { parent: 'approved', moderation: 'passed' },
    featured: true,
    createdAt: '2026-12-05T09:00:00.000Z',
  },
];

export const MOCK_REACTIONS: Readonly<Record<string, readonly ArtworkReaction[]>> = {
  'rainbow-house': [
    { id: 'r1', reactionId: 'colors', childName: 'بطل', avatarId: 'boy', createdAt: '2026-12-09T09:50:00.000Z' },
    { id: 'r2', reactionId: 'love', childName: 'لُجين', avatarId: 'girl-1', createdAt: '2026-12-09T09:35:00.000Z' },
    { id: 'r3', reactionId: 'star', childName: 'كريم', avatarId: 'panda', createdAt: '2026-12-09T09:00:00.000Z' },
  ],
  'garden-house': [
    { id: 'r4', reactionId: 'artist', childName: 'سلمى', avatarId: 'girl-1', createdAt: '2026-12-08T12:00:00.000Z' },
  ],
};
