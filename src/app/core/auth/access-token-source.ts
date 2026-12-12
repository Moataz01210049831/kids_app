import { InjectionToken } from '@angular/core';

/** What the HTTP interceptor needs from the active auth implementation. */
export interface AccessTokenSource {
  /** A valid access token for the current mode, refreshing first if it expired. null when signed out. */
  getAccessToken(): Promise<string | null>;
  /** Forces a refresh (after a 401 token_expired). null if the session could not be renewed. */
  refreshAccessToken(): Promise<string | null>;
  /** False when `token` belongs to an earlier mode or session (a request raced a transition). */
  isCurrentAccessToken(token: string): boolean;
  /** The backend says the parent area is locked (401 parent_locked). */
  markParentLocked(): void;
  /** The backend says the session is over (revoked, reused, invalid): sign out locally. */
  endSession(): Promise<void>;
}

export const ACCESS_TOKEN_SOURCE = new InjectionToken<AccessTokenSource>('AccessTokenSource');
