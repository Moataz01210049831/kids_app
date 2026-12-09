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
