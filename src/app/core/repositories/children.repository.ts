import { InjectionToken } from '@angular/core';

import type { ChildProfile } from '../models';

export type NewChildProfile = Omit<ChildProfile, 'id' | 'createdAt'>;
export type ChildProfileChanges = Partial<NewChildProfile>;

/**
 * Child profiles owned by a parent account. The backend must only ever return or change the
 * signed-in parent's own children (enforced by Firestore Security Rules today).
 */
export interface ChildrenRepository {
  listForParent(parentId: string): Promise<ChildProfile[]>;
  create(parentId: string, input: NewChildProfile): Promise<ChildProfile>;
  update(childId: string, changes: ChildProfileChanges): Promise<void>;
  remove(childId: string): Promise<void>;
}

export const CHILDREN_REPOSITORY = new InjectionToken<ChildrenRepository>('ChildrenRepository');

/** Upper bound for one parent's children query (keeps reads bounded). */
export const MAX_CHILDREN_PER_PARENT = 20;
