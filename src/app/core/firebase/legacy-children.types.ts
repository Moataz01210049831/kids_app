import type { AgeGroupId, AvatarId, InterestId } from '../models';

/**
 * Child profile shape of the disabled Firebase backend (age group, no date of birth). Phase 3 child
 * profiles and child sessions are implemented by the NestJS API only; this stays for reference until
 * the Firebase code is removed.
 */
export interface LegacyChildProfile {
  id: string;
  nickname: string;
  ageGroup: AgeGroupId;
  avatarId: AvatarId;
  interests: InterestId[];
  createdAt: string;
}

export type NewChildProfile = Omit<LegacyChildProfile, 'id' | 'createdAt'>;
export type ChildProfileChanges = Partial<NewChildProfile>;

export interface FirestoreChildrenApi {
  listForParent(parentId: string): Promise<LegacyChildProfile[]>;
  create(parentId: string, input: NewChildProfile): Promise<LegacyChildProfile>;
  update(childId: string, changes: ChildProfileChanges): Promise<void>;
  remove(childId: string): Promise<void>;
}

/** Upper bound for one parent's children query (keeps reads bounded). */
export const MAX_CHILDREN_PER_PARENT = 20;
