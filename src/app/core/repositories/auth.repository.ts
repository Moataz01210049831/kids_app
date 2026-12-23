import type { Signal } from '@angular/core';
import { InjectionToken } from '@angular/core';

/** The signed-in parent, as known to the authentication backend. */
export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  /** Email verification is not implemented yet: false until it is (never assumed true). */
  emailVerified: boolean;
  /**
   * The account accepted the current legal documents. undefined = not known yet (a session cached by an
   * older version, before the server answered): never treated as refused.
   */
  termsAccepted?: boolean;
  /** The account holder confirmed being an adult (neutral age gate). undefined = not known yet. */
  adultConfirmed?: boolean;
}

export interface AuthRegisterInput {
  name: string;
  email: string;
  password: string;
  /** Closed beta invitation code (checked by the server only; never stored in the app). */
  inviteCode?: string;
  /** Version of the legal documents shown in the app and accepted by the user. */
  termsVersion: string;
  /** Neutral age gate: checked by the server, never stored. */
  birthYear: number;
}

export interface AcceptTermsInput {
  termsVersion: string;
  /** Needed once, if the account never confirmed being an adult. */
  birthYear?: number;
}

export interface ResetPasswordInput {
  email: string;
  /** The 8-digit code from the email (Arabic digits and spaces are accepted). */
  code: string;
  newPassword: string;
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
  /** The age gate refused (the message stays neutral). */
  | 'adult-required'
  /** The app showed an older version of the legal documents. */
  | 'terms-outdated'
  /** The password reset code is wrong, expired, used up or replaced by a newer one. */
  | 'invalid-reset-code'
  /** The server can not send email right now (password recovery is unavailable). */
  | 'email-unavailable'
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
 * Implemented by RestAuthRepository (NestJS API).
 */
export interface AuthRepository {
  /** undefined while the saved session is being restored, null when signed out. */
  readonly user: Signal<AuthUser | null | undefined>;
  /** Restores the saved session at app start. Never throws. */
  restore(): Promise<void>;
  /** Creates a parent account and signs it in. */
  register(input: AuthRegisterInput): Promise<AuthUser>;
  login(input: AuthLoginInput): Promise<AuthUser>;
  /** Accepts the current legal documents (parent mode, unlocked). Throws AuthError. */
  acceptTerms(input: AcceptTermsInput): Promise<AuthUser>;
  /**
   * Deletes the parent account and everything in it, after checking the password (parent mode,
   * unlocked). The device is signed out when it succeeds. Throws AuthError.
   */
  deleteAccount(password: string): Promise<void>;
  /** Sends a reset code if the email is registered (the answer is the same either way). Throws AuthError. */
  requestPasswordReset(email: string): Promise<void>;
  /** Sets a new password with the emailed code; every session of the account ends. Throws AuthError. */
  resetPassword(input: ResetPasswordInput): Promise<void>;
  /** Ends the session locally right away, then tells the backend. Never throws. */
  logout(): Promise<void>;
}

export const AUTH_REPOSITORY = new InjectionToken<AuthRepository>('AuthRepository');
