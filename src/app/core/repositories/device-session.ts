import type { Signal } from '@angular/core';
import { InjectionToken } from '@angular/core';

import type { ChildProfile } from '../models';

/** Which mode this device's session is in, as enforced by the server. */
export type SessionMode = 'parent' | 'child';

/**
 * The device session beyond plain sign-in: the server-enforced parent / child modes, the inactivity
 * lock of the parent area and the transitions between them. Every transition is decided by the backend
 * (the app only follows): entering child mode invalidates the parent tokens on the server, and only
 * the parent's password brings parent mode back.
 */
export interface DeviceSession {
  /** undefined while restoring, null when signed out. */
  readonly mode: Signal<SessionMode | null | undefined>;
  /** The child using the device in child mode (age only, never the date of birth). */
  readonly activeChild: Signal<ChildProfile | null>;
  /** Parent mode only: the parent area is locked until the password is entered again. */
  readonly parentLocked: Signal<boolean>;
  /** The server's inactivity limit for the parent area, in seconds. */
  readonly idleLockSeconds: Signal<number>;

  /** Parent → child (works while locked). Throws AuthError. */
  enterChild(childId: string): Promise<void>;
  /** Child → sibling, no password. Throws AuthError. */
  switchChild(childId: string): Promise<void>;
  /** Child → parent with the parent's password (verified by the server). Throws AuthError. */
  exitChild(password: string): Promise<void>;
  /** Unlocks the parent area with the password (verified by the server). Throws AuthError. */
  unlockParent(password: string): Promise<void>;
  /** Locks the parent area now, on the server too. Never throws. */
  lockParent(): Promise<void>;
  /** The server reported the parent area as locked. */
  markParentLocked(): void;
  /** Tells the server the parent is still active (keeps the parent area unlocked). Never throws. */
  recordParentActivity(): Promise<void>;
}

export const DEVICE_SESSION = new InjectionToken<DeviceSession>('DeviceSession');
