import type { AgeGroupId, AvatarId, InterestId } from '../models';

import type { LegacyChildProfile, NewChildProfile } from './legacy-children.types';

/** Shape of a document in the `children` collection (only fields the rules allow). */
export interface ChildProfileDoc {
  parentId: string;
  nickname: string;
  ageGroup: AgeGroupId;
  avatarId: AvatarId;
  interests: InterestId[];
  /** Firestore Timestamp on read; serverTimestamp() sentinel on write. */
  createdAt: unknown;
}

interface TimestampLike {
  toDate(): Date;
}

function isTimestamp(value: unknown): value is TimestampLike {
  return typeof value === 'object' && value !== null && 'toDate' in value && typeof value.toDate === 'function';
}

export function toChildProfileDoc(parentId: string, input: NewChildProfile, createdAt: unknown): ChildProfileDoc {
  return {
    parentId,
    nickname: input.nickname.trim(),
    ageGroup: input.ageGroup,
    avatarId: input.avatarId,
    interests: [...input.interests],
    createdAt,
  };
}

export function fromChildProfileDoc(id: string, doc: ChildProfileDoc): LegacyChildProfile {
  // A just-written document can still hold a pending serverTimestamp (null) in the local cache.
  const created = isTimestamp(doc.createdAt) ? doc.createdAt.toDate() : new Date();
  return {
    id,
    nickname: doc.nickname,
    ageGroup: doc.ageGroup,
    avatarId: doc.avatarId,
    interests: [...doc.interests],
    createdAt: created.toISOString(),
  };
}
