/** Shapes of the NestJS /v1/auth API. */
export interface ApiUser {
  id: string;
  name: string;
  email: string;
  role: 'parent' | 'moderator';
  emailVerified: boolean;
  createdAt: string;
  termsAccepted: boolean;
  adultConfirmed: boolean;
}

export interface ApiAuthResponse {
  user: ApiUser;
  accessToken: string;
  /** Seconds. */
  accessTokenExpiresIn: number;
  refreshToken: string;
}

export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string | string[];
  code?: string;
  retryAfterSeconds?: number;
}

export type ApiAvatarId = 'cat' | 'girl-2' | 'boy' | 'girl-1' | 'panda';
export type ApiInterestId = 'drawing' | 'coloring' | 'stories';

/** Parent-mode response of login, register, refresh, reauthenticate and child-session/exit. */
export interface ApiParentSession extends ApiAuthResponse {
  mode: 'parent';
  /** The parent area is locked for inactivity (unlock with the password). */
  locked: boolean;
  idleLockSeconds: number;
}

/** What a child sees about itself: the age, never the date of birth. */
export interface ApiChildSelf {
  id: string;
  displayName: string;
  age: number;
  avatarId: ApiAvatarId;
  interests: ApiInterestId[];
}

export interface ApiChildSession {
  mode: 'child';
  child: ApiChildSelf;
  parent: { name: string };
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
}

/** Parent view of a child profile (the only one with the date of birth). */
export interface ApiChild {
  id: string;
  displayName: string;
  dateOfBirth: string;
  age: number;
  avatarId: ApiAvatarId;
  interests: ApiInterestId[];
  status: 'active' | 'inactive';
  createdAt: string;
  updatedAt: string;
}

/** Profile picker entry: the computed age, never the date of birth. */
export interface ApiChildProfile {
  id: string;
  displayName: string;
  age: number;
  avatarId: ApiAvatarId;
}
