import type { Signal } from '@angular/core';
import { InjectionToken } from '@angular/core';

/** The signed-in parent, as known to the authentication backend. */
export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  /** Email verification is not implemented yet: false until it is (never assumed true). */
  emailVerified: boolean;
}

export interface AuthRegisterInput {
  name: string;
  email: string;
  password: string;
  /** Closed beta invitation code (checked by the server only; never stored in the app). */
  inviteCode?: string;
}

export interface AuthLoginInput {
  email: string;
  password: string;
  /** Needed once for accounts that have not redeemed an invitation code yet. */
  inviteCode?: string;
}

export type AuthErrorCode =
  | 'email-in-use'
  | 'invalid-email'
  | 'invalid-input'
  | 'invalid-credentials'
  | 'weak-password'
  | 'too-many-requests'
  | 'requires-recent-login'
  | 'session-expired'
  /** The child profile no longer exists or was deactivated. */
  | 'child-unavailable'
  /** Closed beta: an invitation code is needed (registration, or the first sign-in of older accounts). */
  | 'invite-required'
  | 'invalid-invite-code'
  | 'network'
  | 'unknown';

/** Backend-neutral auth error, so pages never depend on a backend's error format. */
export class AuthError extends Error {
  constructor(
    readonly code: AuthErrorCode,
    /** For too-many-requests: seconds until the next attempt is allowed, when known. */
    readonly retryAfterSeconds?: number,
  ) {
    super(code);
    this.name = 'AuthError';
  }
}

/**
 * Parent account authentication. Children never have their own credentials.
 * Implemented by RestAuthRepository (NestJS API, active) and FirebaseAuthRepository (kept, disabled).
 * Email verification and password reset can be added here later as optional capabilities.
 */
export interface AuthRepository {
  /** undefined while the saved session is being restored, null when signed out. */
  readonly user: Signal<AuthUser | null | undefined>;
  /** Restores the saved session at app start. Never throws. */
  restore(): Promise<void>;
  /** Creates a parent account and signs it in. */
  register(input: AuthRegisterInput): Promise<AuthUser>;
  login(input: AuthLoginInput): Promise<AuthUser>;
  /** Ends the session locally right away, then tells the backend. Never throws. */
  logout(): Promise<void>;
}

export const AUTH_REPOSITORY = new InjectionToken<AuthRepository>('AuthRepository');
