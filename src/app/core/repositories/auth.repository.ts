import type { Signal } from '@angular/core';
import { InjectionToken } from '@angular/core';

/** The signed-in parent, as known to the authentication backend. */
export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}

export interface AuthRegisterInput {
  name: string;
  email: string;
  password: string;
}

export interface AuthLoginInput {
  email: string;
  password: string;
}

export type AuthErrorCode =
  | 'email-in-use'
  | 'invalid-email'
  | 'invalid-credentials'
  | 'weak-password'
  | 'too-many-requests'
  | 'requires-recent-login'
  | 'network'
  | 'unknown';

/** Backend-neutral auth error, so pages never depend on Firebase error codes. */
export class AuthError extends Error {
  constructor(readonly code: AuthErrorCode) {
    super(code);
    this.name = 'AuthError';
  }
}

/**
 * Parent account authentication. Children never have their own credentials.
 * Implemented by FirebaseAuthRepository today; an ASP.NET Core implementation can replace it later.
 */
export interface AuthRepository {
  /** undefined while the saved session is being restored, null when signed out. */
  readonly user: Signal<AuthUser | null | undefined>;
  register(input: AuthRegisterInput): Promise<AuthUser>;
  login(input: AuthLoginInput): Promise<AuthUser>;
  logout(): Promise<void>;
  sendEmailVerification(): Promise<void>;
  /** Refreshes emailVerified after the parent clicked the link in the email. */
  reloadUser(): Promise<AuthUser | null>;
  sendPasswordReset(email: string): Promise<void>;
  /** Confirms the parent's password again (e.g. before entering parent mode or deleting data). */
  reauthenticate(password: string): Promise<void>;
}

export const AUTH_REPOSITORY = new InjectionToken<AuthRepository>('AuthRepository');
