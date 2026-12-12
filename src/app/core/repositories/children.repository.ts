import { InjectionToken } from '@angular/core';

import type { ChildProfile, ChildProfileInput, ChildSummary } from '../models';

export type ChildrenErrorCode =
  | 'network'
  | 'invalid-input'
  | 'not-found'
  | 'inactive'
  | 'limit-reached'
  | 'parent-locked'
  | 'session-expired'
  | 'unknown';

export class ChildrenError extends Error {
  constructor(readonly code: ChildrenErrorCode) {
    super(code);
    this.name = 'ChildrenError';
  }
}

/**
 * Child profiles of the signed-in parent. The backend is the source of truth and enforces ownership:
 * every call only ever sees or changes the parent's own children. There is no local fallback.
 */
export interface ChildrenRepository {
  /** Parent (unlocked): every profile with its date of birth. */
  list(): Promise<ChildProfile[]>;
  /** Parent (also while locked): the active profiles for the picker, without dates of birth. */
  profiles(): Promise<ChildSummary[]>;
  /** Child mode: the active siblings for the picker. */
  siblings(): Promise<ChildSummary[]>;
  create(input: ChildProfileInput): Promise<ChildProfile>;
  update(id: string, changes: Partial<ChildProfileInput>): Promise<ChildProfile>;
  setActive(id: string, active: boolean): Promise<ChildProfile>;
  /** Permanent. */
  remove(id: string): Promise<void>;
}

export const CHILDREN_REPOSITORY = new InjectionToken<ChildrenRepository>('ChildrenRepository');
