import type { AuthErrorCode } from '../repositories/auth.repository';

const CODES: Readonly<Record<string, AuthErrorCode>> = {
  'auth/email-already-in-use': 'email-in-use',
  'auth/invalid-email': 'invalid-email',
  'auth/invalid-credential': 'invalid-credentials',
  'auth/wrong-password': 'invalid-credentials',
  'auth/user-not-found': 'invalid-credentials',
  'auth/user-disabled': 'invalid-credentials',
  'auth/weak-password': 'weak-password',
  'auth/password-does-not-meet-requirements': 'weak-password',
  'auth/too-many-requests': 'too-many-requests',
  'auth/requires-recent-login': 'requires-recent-login',
  'auth/network-request-failed': 'network',
};

/** Maps a Firebase Auth error to a backend-neutral code. */
export function toAuthErrorCode(error: unknown): AuthErrorCode {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  return CODES[code] ?? 'unknown';
}
