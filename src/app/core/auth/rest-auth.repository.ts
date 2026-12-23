import { HttpBackend, HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom, timeout, type Observable } from 'rxjs';

import { API_BASE_URL } from '../api/api-config';
import { ageGroupForAge } from '../children/age';
import type { ChildProfile } from '../models';
import { AuthError } from '../repositories/auth.repository';
import type {
  AcceptTermsInput,
  AuthLoginInput,
  AuthRegisterInput,
  AuthRepository,
  AuthUser,
  ResetPasswordInput,
} from '../repositories/auth.repository';
import type { DeviceSession, SessionMode } from '../repositories/device-session';

import type { AccessTokenSource } from './access-token-source';
import type { ApiChildSelf, ApiChildSession, ApiErrorBody, ApiParentSession, ApiUser } from './auth-api.types';
import { TOKEN_STORAGE, type StoredSession } from './token-storage';

/** Refresh this long before the access token actually expires. */
const EXPIRY_MARGIN_MS = 30_000;
/** Don't hold the splash screen for long when the network is slow: start with the cached profile. */
const RESTORE_TIMEOUT_MS = 8_000;
const DEFAULT_IDLE_LOCK_SECONDS = 300;

export function toAuthUser(user: ApiUser): AuthUser {
  return {
    uid: user.id,
    email: user.email,
    displayName: user.name,
    emailVerified: user.emailVerified,
    termsAccepted: user.termsAccepted,
    adultConfirmed: user.adultConfirmed,
  };
}

export function toActiveChild(child: ApiChildSelf): ChildProfile {
  return {
    id: child.id,
    nickname: child.displayName,
    age: child.age,
    ageGroup: ageGroupForAge(child.age),
    avatarId: child.avatarId,
    interests: [...child.interests],
    status: 'active',
  };
}

/** The invitation code as typed (the server ignores spaces, dashes and letter case); omitted when empty. */
function invite(input: { inviteCode?: string }): { inviteCode?: string } {
  const code = input.inviteCode?.trim();
  return code ? { inviteCode: code } : {};
}

/** Maps an HTTP failure from the session endpoints to a backend-neutral AuthError. */
export function toAuthError(error: unknown): AuthError {
  if (error instanceof AuthError) return error;
  if (!(error instanceof HttpErrorResponse)) return new AuthError('unknown');
  const body = (error.error ?? {}) as Partial<ApiErrorBody>;
  switch (error.status) {
    case 0:
      return new AuthError('network');
    case 400:
      if (body.code === 'terms_outdated') return new AuthError('terms-outdated');
      if (body.code === 'invalid_reset_code') return new AuthError('invalid-reset-code');
      return new AuthError(body.code === 'invalid_invite_code' ? 'invalid-invite-code' : 'invalid-input');
    case 403:
      if (body.code === 'adult_required') return new AuthError('adult-required');
      return new AuthError(body.code === 'beta_access_required' ? 'invite-required' : 'unknown');
    case 401:
      return new AuthError(body.code === 'invalid_credentials' ? 'invalid-credentials' : 'session-expired');
    case 404:
      return new AuthError(body.code === 'child_not_found' ? 'child-unavailable' : 'unknown');
    case 409:
      if (body.code === 'email_taken') return new AuthError('email-in-use');
      if (body.code === 'child_inactive') return new AuthError('child-unavailable');
      if (body.code === 'session_changed') return new AuthError('session-expired');
      return new AuthError('unknown');
    case 429: {
      const header = Number(error.headers?.get('Retry-After'));
      const retry = body.retryAfterSeconds ?? (Number.isFinite(header) && header > 0 ? header : undefined);
      return new AuthError('too-many-requests', retry);
    }
    case 503:
      return new AuthError(body.code === 'email_unavailable' ? 'email-unavailable' : 'network');
    default:
      return new AuthError(error.status >= 500 ? 'network' : 'unknown');
  }
}

type LiveSession =
  { mode: 'parent'; user: AuthUser; locked: boolean } | { mode: 'child'; user: AuthUser; child: ChildProfile };

/**
 * The device session against the NestJS API: parent sign-in plus the server-enforced parent/child modes.
 *
 * - Access token: memory only (15 min), always for the current mode.
 * - Refresh token: rotates on every use; kept in secure storage (Android Keystore) under one key that
 *   holds either the parent or the child session, never both.
 * - Refreshes are single-flight: concurrent callers share one request, so a rotated token is never reused.
 * - Mode transitions are serialized and wait for any in-flight refresh; new requests wait for them. A
 *   refresh answer that arrives after the session changed (epoch) is ignored, so a late response can
 *   never bring back credentials of an earlier mode.
 * - Auth calls go through HttpBackend directly (no interceptors), avoiding refresh loops.
 */
@Injectable()
export class RestAuthRepository implements AuthRepository, AccessTokenSource, DeviceSession {
  private readonly http = new HttpClient(inject(HttpBackend));
  private readonly api = inject(API_BASE_URL);
  private readonly storage = inject(TOKEN_STORAGE);

  private readonly state = signal<LiveSession | null | undefined>(undefined);
  readonly user = computed<AuthUser | null | undefined>(() => {
    const s = this.state();
    return s === undefined ? undefined : (s?.user ?? null);
  });
  readonly mode = computed<SessionMode | null | undefined>(() => {
    const s = this.state();
    return s === undefined ? undefined : (s?.mode ?? null);
  });
  readonly activeChild = computed(() => {
    const s = this.state();
    return s?.mode === 'child' ? s.child : null;
  });
  readonly parentLocked = computed(() => {
    const s = this.state();
    return s?.mode === 'parent' && s.locked;
  });
  private readonly idleSeconds = signal(DEFAULT_IDLE_LOCK_SECONDS);
  readonly idleLockSeconds = this.idleSeconds.asReadonly();

  private refreshToken: string | null = null;
  private access: { token: string; expiresAt: number } | null = null;
  private refreshing: Promise<string | null> | null = null;
  /** Incremented whenever the credentials change (new mode, new session, sign-out). */
  private epoch = 0;
  /** Tail of the transition queue; token requests wait for it. */
  private transitions: Promise<void> = Promise.resolve();

  async restore(): Promise<void> {
    const saved = await this.storage.load();
    if (!saved) {
      this.state.set(null);
      return;
    }
    // Signed in from the cache right away (works offline); the refresh below confirms it with the server.
    // The parent area starts locked until the server says otherwise.
    this.refreshToken = saved.refreshToken;
    this.state.set(
      saved.mode === 'child'
        ? { mode: 'child', user: saved.user, child: saved.child }
        : { mode: 'parent', user: saved.user, locked: true },
    );
    await this.refreshAccessToken(RESTORE_TIMEOUT_MS);
  }

  async register(input: AuthRegisterInput): Promise<AuthUser> {
    const body = {
      name: input.name.trim(),
      email: input.email.trim(),
      password: input.password,
      ...invite(input),
      termsVersion: input.termsVersion,
      birthYear: input.birthYear,
    };
    return this.authenticate(this.http.post<ApiParentSession>(`${this.api}/auth/register`, body));
  }

  async login(input: AuthLoginInput): Promise<AuthUser> {
    const body = { email: input.email.trim(), password: input.password, ...invite(input) };
    return this.authenticate(this.http.post<ApiParentSession>(`${this.api}/auth/login`, body));
  }

  async acceptTerms(input: AcceptTermsInput): Promise<AuthUser> {
    if (this.mode() !== 'parent' || this.parentLocked()) throw new AuthError('session-expired');
    const body = input.birthYear === undefined ? { termsVersion: input.termsVersion } : input;
    try {
      const token = await this.getAccessToken();
      if (!token) throw new AuthError('session-expired');
      const response = await firstValueFrom(
        this.http.post<ApiUser>(`${this.api}/auth/terms`, body, { headers: bearer(token) }),
      );
      const user = toAuthUser(response);
      const s = this.state();
      if (s?.mode === 'parent' && this.refreshToken) {
        this.state.set({ ...s, user });
        await this.persist({ mode: 'parent', refreshToken: this.refreshToken, user });
      }
      return user;
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 401 && errorCode(error) === 'parent_locked') {
        this.markParentLocked();
      }
      throw toAuthError(error);
    }
  }

  async deleteAccount(password: string): Promise<void> {
    if (this.mode() !== 'parent' || this.parentLocked()) throw new AuthError('session-expired');
    try {
      const token = await this.getAccessToken();
      if (!token) throw new AuthError('session-expired');
      await firstValueFrom(this.http.post(`${this.api}/account/delete`, { password }, { headers: bearer(token) }));
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 401 && errorCode(error) === 'parent_locked') {
        this.markParentLocked();
        throw new AuthError('session-expired');
      }
      throw toAuthError(error);
    }
    // The account no longer exists: nothing to revoke on the server.
    await this.endSession();
  }

  async requestPasswordReset(email: string): Promise<void> {
    try {
      await firstValueFrom(this.http.post(`${this.api}/auth/password/forgot`, { email: email.trim() }));
    } catch (error) {
      throw toAuthError(error);
    }
  }

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const body = { email: input.email.trim(), code: input.code, newPassword: input.newPassword };
    try {
      await firstValueFrom(this.http.post(`${this.api}/auth/password/reset`, body));
    } catch (error) {
      throw toAuthError(error);
    }
  }

  /** Works in both modes and needs no password (full device sign-out). */
  async logout(): Promise<void> {
    const token = this.refreshToken;
    await this.endSession();
    if (!token) return;
    try {
      await firstValueFrom(this.http.post(`${this.api}/auth/logout`, { refreshToken: token }));
    } catch {
      // Offline: the session simply expires on the server; this device no longer holds the token.
    }
  }

  // ---------- DeviceSession ----------

  enterChild(childId: string): Promise<void> {
    return this.transition('parent', async (token) => {
      const url = `${this.api}/children/${encodeURIComponent(childId)}/session`;
      const response = await firstValueFrom(this.http.post<ApiChildSession>(url, {}, { headers: bearer(token) }));
      await this.applyChild(response);
    });
  }

  switchChild(childId: string): Promise<void> {
    if (this.activeChild()?.id === childId) return Promise.resolve();
    return this.transition('child', async (token) => {
      const response = await firstValueFrom(
        this.http.post<ApiChildSession>(`${this.api}/child-session/switch`, { childId }, { headers: bearer(token) }),
      );
      await this.applyChild(response);
    });
  }

  exitChild(password: string): Promise<void> {
    return this.transition('child', async (token) => {
      const response = await firstValueFrom(
        this.http.post<ApiParentSession>(`${this.api}/child-session/exit`, { password }, { headers: bearer(token) }),
      );
      await this.applyParent(response);
    });
  }

  unlockParent(password: string): Promise<void> {
    return this.transition('parent', async (token) => {
      const response = await firstValueFrom(
        this.http.post<ApiParentSession>(`${this.api}/auth/reauthenticate`, { password }, { headers: bearer(token) }),
      );
      await this.applyParent(response);
    });
  }

  async lockParent(): Promise<void> {
    if (this.mode() !== 'parent') return;
    this.markParentLocked();
    try {
      const token = await this.getAccessToken();
      if (token) await firstValueFrom(this.http.post(`${this.api}/auth/lock`, {}, { headers: bearer(token) }));
    } catch {
      // Offline: the server locks it anyway after the inactivity limit.
    }
  }

  markParentLocked(): void {
    const s = this.state();
    if (s?.mode === 'parent' && !s.locked) this.state.set({ ...s, locked: true });
  }

  async recordParentActivity(): Promise<void> {
    if (this.mode() !== 'parent' || this.parentLocked()) return;
    try {
      const token = await this.getAccessToken();
      if (token) await firstValueFrom(this.http.post(`${this.api}/auth/activity`, {}, { headers: bearer(token) }));
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 401 && errorCode(error) === 'parent_locked') {
        this.markParentLocked();
      }
    }
  }

  // ---------- AccessTokenSource (HTTP interceptor) ----------

  async getAccessToken(): Promise<string | null> {
    await this.transitions;
    return this.currentAccessToken();
  }

  refreshAccessToken(timeoutMs?: number): Promise<string | null> {
    this.refreshing ??= this.doRefresh(timeoutMs).finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  isCurrentAccessToken(token: string): boolean {
    return this.access?.token === token;
  }

  async endSession(): Promise<void> {
    this.epoch += 1;
    this.refreshToken = null;
    this.access = null;
    this.state.set(null);
    await this.storage.clear();
  }

  // ---------- internals ----------

  private async currentAccessToken(): Promise<string | null> {
    if (this.access && this.access.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return this.access.token;
    if (!this.refreshToken) return null;
    return this.refreshAccessToken();
  }

  /**
   * Runs one mode transition at a time, after any in-flight refresh, with a fresh token of the expected
   * mode. Failures change nothing locally, except when the server says this session no longer exists:
   * then the device signs out (fail safe).
   */
  private transition(expected: SessionMode, run: (token: string) => Promise<void>): Promise<void> {
    const task = this.transitions.then(async () => {
      await this.refreshing;
      if (this.mode() !== expected) throw new AuthError('session-expired');
      const token = await this.currentAccessToken();
      if (!token) throw new AuthError('session-expired');
      try {
        await run(token);
      } catch (error) {
        const mapped = toAuthError(error);
        if (mapped.code === 'session-expired') await this.endSession();
        throw mapped;
      }
    });
    this.transitions = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  private async doRefresh(timeoutMs?: number): Promise<string | null> {
    const token = this.refreshToken;
    const mode = this.mode();
    const epoch = this.epoch;
    if (!token || !mode) return null;
    try {
      let request: Observable<ApiParentSession | ApiChildSession> =
        mode === 'child'
          ? this.http.post<ApiChildSession>(`${this.api}/child-session/refresh`, { refreshToken: token })
          : this.http.post<ApiParentSession>(`${this.api}/auth/refresh`, { refreshToken: token });
      if (timeoutMs) request = request.pipe(timeout(timeoutMs));
      const response = await firstValueFrom(request);
      // Signed out (or switched) meanwhile: never resurrect the older credentials.
      if (epoch !== this.epoch) return this.access?.token ?? null;
      if (response.mode === 'child') await this.applyChild(response);
      else await this.applyParent(response);
      return response.accessToken;
    } catch (error) {
      if (epoch !== this.epoch) return this.access?.token ?? null;
      // The server rejected the session (revoked, expired, reused): sign out. Network problems keep it.
      if (error instanceof HttpErrorResponse && (error.status === 401 || error.status === 400)) {
        await this.endSession();
      }
      return null;
    }
  }

  private async authenticate(request: Observable<ApiParentSession>): Promise<AuthUser> {
    try {
      const response = await firstValueFrom(request);
      await this.applyParent(response);
      return toAuthUser(response.user);
    } catch (error) {
      throw toAuthError(error);
    }
  }

  private async applyParent(response: ApiParentSession): Promise<void> {
    const user = toAuthUser(response.user);
    this.setCredentials(response.accessToken, response.accessTokenExpiresIn, response.refreshToken);
    if (response.idleLockSeconds > 0) this.idleSeconds.set(response.idleLockSeconds);
    await this.persist({ mode: 'parent', refreshToken: response.refreshToken, user });
    this.state.set({ mode: 'parent', user, locked: response.locked === true });
  }

  private async applyChild(response: ApiChildSession): Promise<void> {
    const previous = this.state();
    const user: AuthUser = {
      uid: previous?.user.uid ?? '',
      email: previous?.user.email ?? null,
      displayName: response.parent.name,
      emailVerified: previous?.user.emailVerified ?? false,
      termsAccepted: previous?.user.termsAccepted,
      adultConfirmed: previous?.user.adultConfirmed,
    };
    const child = toActiveChild(response.child);
    // The parent credentials leave memory first, then storage (same key, overwritten).
    this.setCredentials(response.accessToken, response.accessTokenExpiresIn, response.refreshToken);
    this.state.set({ mode: 'child', user, child });
    await this.persist({ mode: 'child', refreshToken: response.refreshToken, user, child });
  }

  private setCredentials(accessToken: string, expiresInSeconds: number, refreshToken: string): void {
    this.epoch += 1;
    this.refreshToken = refreshToken;
    this.access = { token: accessToken, expiresAt: Date.now() + expiresInSeconds * 1000 };
  }

  /**
   * Saves the rotated token. If secure storage fails, the saved session is removed rather than left
   * behind with credentials of an earlier mode (the app keeps working until it is closed).
   */
  private async persist(session: StoredSession): Promise<void> {
    try {
      await this.storage.save(session);
    } catch {
      await this.storage.clear().catch(() => undefined);
    }
  }
}

function bearer(token: string): HttpHeaders {
  return new HttpHeaders({ Authorization: `Bearer ${token}` });
}

function errorCode(error: HttpErrorResponse): string | undefined {
  return (error.error as Partial<ApiErrorBody> | null)?.code;
}
