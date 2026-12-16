import type { UserRole } from '../users/user.schema';

/** A parent (or moderator) account calling with a parent-mode access token. */
export interface AccountPrincipal {
  kind: 'account';
  userId: string;
  role: UserRole;
  sessionId: string;
  generation: number;
  /** True when the parent area is locked for inactivity (only @AllowLockedParent routes get here). */
  locked: boolean;
}

/** A child using a device session in child mode. Never carries a parent role. */
export interface ChildPrincipal {
  kind: 'child';
  childId: string;
  parentId: string;
  sessionId: string;
  generation: number;
}

export type Principal = AccountPrincipal | ChildPrincipal;

/** Every role a route can allow. 'child' must be listed explicitly: routes are parent-only by default. */
export type AppRole = UserRole | 'child';

/** Claims inside a parent-mode access token (audience JWT_AUDIENCE). */
export interface AccessTokenClaims {
  sub: string;
  role: UserRole;
  sid: string;
  /** Session generation; tokens issued before Phase 3 have none and count as generation 0. */
  gen?: number;
  typ: 'access';
}

/** Claims inside a child access token (audience `${JWT_AUDIENCE}:child`). */
export interface ChildTokenClaims {
  sub: string;
  pid: string;
  sid: string;
  gen: number;
  typ: 'child';
}

/** Machine-readable error codes sent to clients in ErrorBody.code. */
export const AUTH_ERRORS = {
  invalidCredentials: 'invalid_credentials',
  emailTaken: 'email_taken',
  loginThrottled: 'login_throttled',
  missingToken: 'missing_token',
  invalidToken: 'invalid_token',
  tokenExpired: 'token_expired',
  sessionRevoked: 'session_revoked',
  /** The token belongs to an earlier mode of this session (e.g. a parent token after entering child mode). */
  sessionModeChanged: 'session_mode_changed',
  /** The session changed concurrently (another transition won); nothing was changed by this request. */
  sessionChanged: 'session_changed',
  parentLocked: 'parent_locked',
  invalidRefreshToken: 'invalid_refresh_token',
  refreshTokenReused: 'refresh_token_reused',
  forbiddenRole: 'forbidden_role',
  /** Closed beta: the account (or this older session) has not redeemed an invitation code. */
  betaAccessRequired: 'beta_access_required',
  invalidInviteCode: 'invalid_invite_code',
  inviteCodeThrottled: 'invite_code_throttled',
} as const;

export const CHILD_ERRORS = {
  notFound: 'child_not_found',
  inactive: 'child_inactive',
  limitReached: 'children_limit_reached',
} as const;
