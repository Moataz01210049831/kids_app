import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { API_BASE_URL } from '../api/api-config';
import type { AuthError } from '../repositories/auth.repository';
import { TEST_CONSENT } from '../testing/test-consent';

import type { ApiChildSession, ApiParentSession } from './auth-api.types';
import { RestAuthRepository } from './rest-auth.repository';
import { parseStoredSession, TOKEN_STORAGE, type StoredSession, type TokenStorage } from './token-storage';

const API = 'https://api.test/v1';

class MemoryStorage implements TokenStorage {
  value: StoredSession | null = null;
  failSaves = false;
  async load() {
    return this.value;
  }
  async save(session: StoredSession) {
    if (this.failSaves) throw new Error('keystore unavailable');
    this.value = session;
  }
  async clear() {
    this.value = null;
  }
}

const PARENT_USER = {
  uid: 'u1',
  email: 'a@b.co',
  displayName: 'أحمد',
  emailVerified: false,
  termsAccepted: true,
  adultConfirmed: true,
};

const response = (n = 1, locked = false): ApiParentSession => ({
  user: {
    id: 'u1',
    name: 'أحمد',
    email: 'a@b.co',
    role: 'parent',
    emailVerified: false,
    createdAt: '2026-12-12T00:00:00Z',
    termsAccepted: true,
    adultConfirmed: true,
  },
  accessToken: `access-${n}`,
  accessTokenExpiresIn: 900,
  refreshToken: `refresh-${n}`,
  mode: 'parent',
  locked,
  idleLockSeconds: 300,
});

const childResponse = (n = 1, id = 'c1'): ApiChildSession => ({
  mode: 'child',
  child: { id, displayName: 'سلمى', age: 8, avatarId: 'girl-1', interests: ['drawing'] },
  parent: { name: 'أحمد' },
  accessToken: `child-access-${n}`,
  accessTokenExpiresIn: 900,
  refreshToken: `child-refresh-${n}`,
});

/** Lets pending promise chains reach the next HTTP call. */
const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('RestAuthRepository', () => {
  let repo: RestAuthRepository;
  let http: HttpTestingController;
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
        { provide: TOKEN_STORAGE, useValue: storage },
        RestAuthRepository,
      ],
    });
    repo = TestBed.inject(RestAuthRepository);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('logs in, keeps the access token in memory and the refresh token in secure storage', async () => {
    const pending = repo.login({ email: ' a@b.co ', password: 'secret123' });
    const req = http.expectOne(`${API}/auth/login`);
    expect(req.request.body).toEqual({ email: 'a@b.co', password: 'secret123' });
    req.flush(response());
    const user = await pending;

    expect(user).toEqual(PARENT_USER);
    expect(repo.user()).toEqual(user);
    expect(storage.value?.refreshToken).toBe('refresh-1');
    expect(JSON.stringify(storage.value)).not.toContain('access-1');
    expect(JSON.stringify(storage.value)).not.toContain('secret123');
    expect(await repo.getAccessToken()).toBe('access-1');
  });

  it('registers and signs in', async () => {
    const pending = repo.register({ name: ' أحمد ', email: 'a@b.co', password: 'secret123', ...TEST_CONSENT });
    const req = http.expectOne(`${API}/auth/register`);
    expect(req.request.body).toEqual({ name: 'أحمد', email: 'a@b.co', password: 'secret123', ...TEST_CONSENT });
    req.flush(response(), { status: 201, statusText: 'Created' });
    await pending;
    expect(repo.user()?.uid).toBe('u1');
  });

  it.each([
    [403, { code: 'adult_required' }, 'adult-required'],
    [400, { code: 'terms_outdated' }, 'terms-outdated'],
  ])('maps a refused registration (HTTP %s) to %s', async (status, body, code) => {
    const pending = repo.register({ name: 'أحمد', email: 'a@b.co', password: 'secret123', ...TEST_CONSENT });
    http.expectOne(`${API}/auth/register`).flush(body, { status, statusText: 'Error' });
    await expect(pending).rejects.toMatchObject({ code });
    expect(repo.user()).toBeUndefined();
    expect(storage.value).toBeNull();
  });

  it('accepts the current terms and keeps the updated account (memory and storage)', async () => {
    const signIn = repo.login({ email: 'a@b.co', password: 'secret123' });
    const legacy = response();
    legacy.user = { ...legacy.user, termsAccepted: false, adultConfirmed: false };
    http.expectOne(`${API}/auth/login`).flush(legacy);
    await signIn;
    expect(repo.user()?.termsAccepted).toBe(false);

    const accepting = repo.acceptTerms({ termsVersion: TEST_CONSENT.termsVersion, birthYear: 1980 });
    await flushMicrotasks();
    const req = http.expectOne(`${API}/auth/terms`);
    expect(req.request.headers.get('Authorization')).toBe('Bearer access-1');
    expect(req.request.body).toEqual({ termsVersion: TEST_CONSENT.termsVersion, birthYear: 1980 });
    req.flush(response().user);
    await accepting;
    expect(repo.user()).toEqual(PARENT_USER);
    expect(storage.value?.user).toEqual(PARENT_USER);
    expect(JSON.stringify(storage.value)).not.toContain('1980');
  });

  it('accepting the terms needs an unlocked parent area', async () => {
    const signIn = repo.login({ email: 'a@b.co', password: 'secret123' });
    http.expectOne(`${API}/auth/login`).flush(response(1, true));
    await signIn;
    await expect(repo.acceptTerms({ termsVersion: TEST_CONSENT.termsVersion })).rejects.toMatchObject({
      code: 'session-expired',
    });
    http.expectNone(`${API}/auth/terms`);
  });

  it.each([
    [401, { code: 'invalid_credentials' }, 'invalid-credentials'],
    [409, { code: 'email_taken' }, 'email-in-use'],
    [400, { message: ['email must be a valid email address'] }, 'invalid-input'],
    [500, {}, 'network'],
  ])('maps HTTP %s to %s', async (status, body, code) => {
    const pending = repo.login({ email: 'a@b.co', password: 'x' });
    http.expectOne(`${API}/auth/login`).flush(body, { status, statusText: 'Error' });
    await expect(pending).rejects.toMatchObject({ code });
    expect(repo.user()).toBeUndefined();
  });

  describe('account deletion', () => {
    const signIn = async (locked = false) => {
      const pending = repo.login({ email: 'a@b.co', password: 'secret123' });
      http.expectOne(`${API}/auth/login`).flush(response(1, locked));
      await pending;
    };

    it('deletes the account with the password, then signs the device out', async () => {
      await signIn();
      const deleting = repo.deleteAccount('secret123');
      await flushMicrotasks();
      const req = http.expectOne(`${API}/account/delete`);
      expect(req.request.headers.get('Authorization')).toBe('Bearer access-1');
      expect(req.request.body).toEqual({ password: 'secret123' });
      req.flush(null, { status: 204, statusText: 'No Content' });
      await deleting;
      expect(repo.user()).toBeNull();
      expect(storage.value).toBeNull();
      // Nothing left to revoke: no logout call.
      http.expectNone(`${API}/auth/logout`);
    });

    it('keeps the session when the password is wrong', async () => {
      await signIn();
      const deleting = repo.deleteAccount('wrong');
      await flushMicrotasks();
      http
        .expectOne(`${API}/account/delete`)
        .flush({ code: 'invalid_credentials' }, { status: 401, statusText: 'Unauthorized' });
      await expect(deleting).rejects.toMatchObject({ code: 'invalid-credentials' });
      expect(repo.user()?.uid).toBe('u1');
      expect(storage.value?.refreshToken).toBe('refresh-1');
    });

    it('needs an unlocked parent area', async () => {
      await signIn(true);
      await expect(repo.deleteAccount('secret123')).rejects.toMatchObject({ code: 'session-expired' });
      http.expectNone(`${API}/account/delete`);
      expect(repo.user()?.uid).toBe('u1');
    });

    it('locks the parent area when the server says it is locked', async () => {
      await signIn();
      const deleting = repo.deleteAccount('secret123');
      await flushMicrotasks();
      http
        .expectOne(`${API}/account/delete`)
        .flush({ code: 'parent_locked' }, { status: 401, statusText: 'Unauthorized' });
      await expect(deleting).rejects.toMatchObject({ code: 'session-expired' });
      expect(repo.parentLocked()).toBe(true);
      expect(repo.user()?.uid).toBe('u1');
    });
  });

  describe('password recovery', () => {
    it('asks for a code (no session needed)', async () => {
      const pending = repo.requestPasswordReset(' a@b.co ');
      const req = http.expectOne(`${API}/auth/password/forgot`);
      expect(req.request.body).toEqual({ email: 'a@b.co' });
      expect(req.request.headers.has('Authorization')).toBe(false);
      req.flush({}, { status: 202, statusText: 'Accepted' });
      await pending;
    });

    it('sets the new password with the code', async () => {
      const pending = repo.resetPassword({ email: 'a@b.co ', code: '12345678', newPassword: 'new password 1' });
      const req = http.expectOne(`${API}/auth/password/reset`);
      expect(req.request.body).toEqual({ email: 'a@b.co', code: '12345678', newPassword: 'new password 1' });
      req.flush(null, { status: 204, statusText: 'No Content' });
      await pending;
    });

    it.each([
      [400, { code: 'invalid_reset_code' }, 'invalid-reset-code'],
      [400, { message: ['code must match'] }, 'invalid-input'],
      [503, { code: 'email_unavailable' }, 'email-unavailable'],
      [429, {}, 'too-many-requests'],
    ])('maps HTTP %s %j to %s', async (status, body, code) => {
      const pending = repo.resetPassword({ email: 'a@b.co', code: '12345678', newPassword: 'new password 1' });
      http.expectOne(`${API}/auth/password/reset`).flush(body, { status, statusText: 'Error' });
      await expect(pending).rejects.toMatchObject({ code });
    });

    it('reports when email can not be sent', async () => {
      const pending = repo.requestPasswordReset('a@b.co');
      http
        .expectOne(`${API}/auth/password/forgot`)
        .flush({ code: 'email_unavailable' }, { status: 503, statusText: 'Service Unavailable' });
      await expect(pending).rejects.toMatchObject({ code: 'email-unavailable' });
    });
  });

  it('reports the wait time when throttled', async () => {
    const pending = repo.login({ email: 'a@b.co', password: 'x' });
    http
      .expectOne(`${API}/auth/login`)
      .flush({ code: 'login_throttled', retryAfterSeconds: 42 }, { status: 429, statusText: 'Too Many Requests' });
    const error = (await pending.catch((e: unknown) => e)) as AuthError;
    expect(error.code).toBe('too-many-requests');
    expect(error.retryAfterSeconds).toBe(42);
  });

  it('reports network failures', async () => {
    const pending = repo.login({ email: 'a@b.co', password: 'x' });
    http.expectOne(`${API}/auth/login`).error(new ProgressEvent('error'));
    await expect(pending).rejects.toMatchObject({ code: 'network' });
  });

  describe('restore', () => {
    it('is signed out when nothing is saved', async () => {
      await repo.restore();
      expect(repo.user()).toBeNull();
    });

    it('restores the session and saves the rotated refresh token', async () => {
      storage.value = { mode: 'parent', refreshToken: 'refresh-1', user: PARENT_USER };
      const pending = repo.restore();
      await flushMicrotasks();
      const req = http.expectOne(`${API}/auth/refresh`);
      expect(req.request.body).toEqual({ refreshToken: 'refresh-1' });
      req.flush(response(2));
      await pending;
      expect(repo.user()?.uid).toBe('u1');
      expect(storage.value?.refreshToken).toBe('refresh-2');
    });

    it('signs out when the server rejects the session', async () => {
      storage.value = { mode: 'parent', refreshToken: 'refresh-1', user: PARENT_USER };
      const pending = repo.restore();
      await flushMicrotasks();
      http
        .expectOne(`${API}/auth/refresh`)
        .flush({ code: 'refresh_token_reused' }, { status: 401, statusText: 'Unauthorized' });
      await pending;
      expect(repo.user()).toBeNull();
      expect(storage.value).toBeNull();
    });

    it('stays signed in offline with the cached profile', async () => {
      storage.value = { mode: 'parent', refreshToken: 'refresh-1', user: PARENT_USER };
      const pending = repo.restore();
      await flushMicrotasks();
      http.expectOne(`${API}/auth/refresh`).error(new ProgressEvent('error'));
      await pending;
      expect(repo.user()?.uid).toBe('u1');
      expect(storage.value?.refreshToken).toBe('refresh-1');
    });
  });

  it('shares one refresh between concurrent callers (a rotated token is never reused)', async () => {
    storage.value = { mode: 'parent', refreshToken: 'refresh-1', user: PARENT_USER };
    const restoring = repo.restore();
    await flushMicrotasks();
    http.expectOne(`${API}/auth/refresh`).flush(response(2));
    await restoring;

    const a = repo.refreshAccessToken();
    const b = repo.refreshAccessToken();
    const c = repo.refreshAccessToken();
    await flushMicrotasks();
    const req = http.expectOne(`${API}/auth/refresh`);
    expect(req.request.body).toEqual({ refreshToken: 'refresh-2' });
    req.flush(response(3));
    expect(await Promise.all([a, b, c])).toEqual(['access-3', 'access-3', 'access-3']);
  });

  it('signs out locally at once, then revokes the session on the server', async () => {
    const pending = repo.login({ email: 'a@b.co', password: 'secret123' });
    http.expectOne(`${API}/auth/login`).flush(response());
    await pending;

    const out = repo.logout();
    expect(repo.user()).toBeNull();
    await flushMicrotasks();
    const req = http.expectOne(`${API}/auth/logout`);
    expect(req.request.body).toEqual({ refreshToken: 'refresh-1' });
    req.flush(null, { status: 204, statusText: 'No Content' });
    await out;
    expect(storage.value).toBeNull();
    expect(await repo.getAccessToken()).toBeNull();
  });

  async function signedIn(): Promise<void> {
    const pending = repo.login({ email: 'a@b.co', password: 'secret123' });
    http.expectOne(`${API}/auth/login`).flush(response());
    await pending;
  }

  async function inChildMode(): Promise<void> {
    await signedIn();
    const entering = repo.enterChild('c1');
    await flushMicrotasks();
    http.expectOne(`${API}/children/c1/session`).flush(childResponse());
    await entering;
  }

  it('reads Phase 2 saved sessions (no mode) as parent sessions', () => {
    const raw = JSON.stringify({ refreshToken: 'r', user: PARENT_USER });
    expect(parseStoredSession(raw)).toEqual({ mode: 'parent', refreshToken: 'r', user: PARENT_USER });
    expect(parseStoredSession(JSON.stringify({ mode: 'child', refreshToken: 'r', user: PARENT_USER }))).toBeNull();
    expect(parseStoredSession('{not json')).toBeNull();
  });

  describe('session modes', () => {
    it('entering child mode replaces the parent credentials everywhere on the device', async () => {
      await signedIn();
      const entering = repo.enterChild('c1');
      await flushMicrotasks();
      const req = http.expectOne(`${API}/children/c1/session`);
      expect(req.request.headers.get('Authorization')).toBe('Bearer access-1');
      req.flush(childResponse());
      await entering;

      expect(repo.mode()).toBe('child');
      expect(repo.activeChild()).toMatchObject({ id: 'c1', nickname: 'سلمى', age: 8, ageGroup: '7-9' });
      expect(repo.parentLocked()).toBe(false);
      expect(await repo.getAccessToken()).toBe('child-access-1');
      expect(repo.isCurrentAccessToken('access-1')).toBe(false);
      expect(storage.value).toMatchObject({ mode: 'child', refreshToken: 'child-refresh-1' });
      expect(JSON.stringify(storage.value)).not.toContain('"refresh-1"');
      expect(JSON.stringify(storage.value)).not.toContain('access');
    });

    it('child mode refreshes through the child endpoint only', async () => {
      await inChildMode();
      const refreshing = repo.refreshAccessToken();
      await flushMicrotasks();
      const req = http.expectOne(`${API}/child-session/refresh`);
      expect(req.request.body).toEqual({ refreshToken: 'child-refresh-1' });
      req.flush(childResponse(2));
      expect(await refreshing).toBe('child-access-2');
      expect(storage.value?.refreshToken).toBe('child-refresh-2');
    });

    it('restores child mode after a restart', async () => {
      storage.value = {
        mode: 'child',
        refreshToken: 'child-refresh-1',
        user: PARENT_USER,
        child: {
          id: 'c1',
          nickname: 'سلمى',
          age: 8,
          ageGroup: '7-9',
          avatarId: 'girl-1',
          interests: [],
          status: 'active',
        },
      };
      const restoring = repo.restore();
      await flushMicrotasks();
      expect(repo.mode()).toBe('child');
      http.expectOne(`${API}/child-session/refresh`).flush(childResponse(2));
      await restoring;
      expect(repo.activeChild()?.id).toBe('c1');
      expect(await repo.getAccessToken()).toBe('child-access-2');
    });

    it('switches siblings with the child token, no password', async () => {
      await inChildMode();
      const switching = repo.switchChild('c2');
      await flushMicrotasks();
      const req = http.expectOne(`${API}/child-session/switch`);
      expect(req.request.headers.get('Authorization')).toBe('Bearer child-access-1');
      expect(req.request.body).toEqual({ childId: 'c2' });
      req.flush(childResponse(2, 'c2'));
      await switching;
      expect(repo.activeChild()?.id).toBe('c2');
    });

    it('returns to parent mode only with the password accepted by the server', async () => {
      await inChildMode();
      const wrong = repo.exitChild('nope');
      await flushMicrotasks();
      http
        .expectOne(`${API}/child-session/exit`)
        .flush({ code: 'invalid_credentials' }, { status: 401, statusText: 'Unauthorized' });
      await expect(wrong).rejects.toMatchObject({ code: 'invalid-credentials' });
      expect(repo.mode()).toBe('child');

      const exiting = repo.exitChild('secret123');
      await flushMicrotasks();
      const req = http.expectOne(`${API}/child-session/exit`);
      expect(req.request.body).toEqual({ password: 'secret123' });
      expect(req.request.headers.get('Authorization')).toBe('Bearer child-access-1');
      req.flush(response(5));
      await exiting;
      expect(repo.mode()).toBe('parent');
      expect(repo.parentLocked()).toBe(false);
      expect(storage.value).toMatchObject({ mode: 'parent', refreshToken: 'refresh-5' });
      expect(JSON.stringify(storage.value)).not.toContain('secret123');
    });

    it('unlocks the parent area through the server', async () => {
      await signedIn();
      repo.markParentLocked();
      expect(repo.parentLocked()).toBe(true);
      const unlocking = repo.unlockParent('secret123');
      await flushMicrotasks();
      const req = http.expectOne(`${API}/auth/reauthenticate`);
      expect(req.request.headers.get('Authorization')).toBe('Bearer access-1');
      req.flush(response(2));
      await unlocking;
      expect(repo.parentLocked()).toBe(false);
      expect(await repo.getAccessToken()).toBe('access-2');
    });

    it('locks on the server when asked', async () => {
      await signedIn();
      const locking = repo.lockParent();
      expect(repo.parentLocked()).toBe(true);
      await flushMicrotasks();
      http.expectOne(`${API}/auth/lock`).flush(null, { status: 204, statusText: 'No Content' });
      await locking;
    });

    it('restored parent sessions stay locked until the server says otherwise', async () => {
      storage.value = { mode: 'parent', refreshToken: 'refresh-1', user: PARENT_USER };
      const restoring = repo.restore();
      await flushMicrotasks();
      expect(repo.parentLocked()).toBe(true);
      http.expectOne(`${API}/auth/refresh`).flush(response(2, true));
      await restoring;
      expect(repo.parentLocked()).toBe(true);

      const again = repo.refreshAccessToken();
      await flushMicrotasks();
      http.expectOne(`${API}/auth/refresh`).flush(response(3, false));
      await again;
      expect(repo.parentLocked()).toBe(false);
    });

    it('a transition waits for an in-flight refresh and uses the rotated token', async () => {
      await signedIn();
      const refreshing = repo.refreshAccessToken();
      const entering = repo.enterChild('c1');
      await flushMicrotasks();
      expect(http.match(`${API}/children/c1/session`)).toHaveLength(0);
      http.expectOne(`${API}/auth/refresh`).flush(response(2));
      await refreshing;
      await flushMicrotasks();
      const req = http.expectOne(`${API}/children/c1/session`);
      expect(req.request.headers.get('Authorization')).toBe('Bearer access-2');
      req.flush(childResponse());
      await entering;
      expect(storage.value?.refreshToken).toBe('child-refresh-1');
    });

    it('token requests wait for a transition, then get the new mode token', async () => {
      await signedIn();
      const entering = repo.enterChild('c1');
      const token = repo.getAccessToken();
      await flushMicrotasks();
      http.expectOne(`${API}/children/c1/session`).flush(childResponse());
      await entering;
      expect(await token).toBe('child-access-1');
    });

    it('a refresh answer arriving after sign-out never restores the old credentials', async () => {
      await signedIn();
      const refreshing = repo.refreshAccessToken();
      await flushMicrotasks();
      const req = http.expectOne(`${API}/auth/refresh`);
      const out = repo.logout();
      req.flush(response(9));
      await refreshing;
      await flushMicrotasks();
      http.expectOne(`${API}/auth/logout`).flush(null, { status: 204, statusText: 'No Content' });
      await out;
      expect(repo.user()).toBeNull();
      expect(storage.value).toBeNull();
      expect(await repo.getAccessToken()).toBeNull();
    });

    it('signs out when the server says the session no longer exists during a transition', async () => {
      await signedIn();
      const entering = repo.enterChild('c1');
      await flushMicrotasks();
      http
        .expectOne(`${API}/children/c1/session`)
        .flush({ code: 'session_mode_changed' }, { status: 401, statusText: 'Unauthorized' });
      await expect(entering).rejects.toMatchObject({ code: 'session-expired' });
      expect(repo.user()).toBeNull();
      expect(storage.value).toBeNull();
    });

    it('keeps parent mode when a child is unavailable or the network fails', async () => {
      await signedIn();
      const inactive = repo.enterChild('c1');
      await flushMicrotasks();
      http
        .expectOne(`${API}/children/c1/session`)
        .flush({ code: 'child_inactive' }, { status: 409, statusText: 'Conflict' });
      await expect(inactive).rejects.toMatchObject({ code: 'child-unavailable' });

      const offline = repo.enterChild('c1');
      await flushMicrotasks();
      http.expectOne(`${API}/children/c1/session`).error(new ProgressEvent('error'));
      await expect(offline).rejects.toMatchObject({ code: 'network' });
      expect(repo.mode()).toBe('parent');
      expect(storage.value?.mode).toBe('parent');
    });

    it('never leaves parent credentials in storage when saving the child session fails', async () => {
      await signedIn();
      storage.failSaves = true;
      const entering = repo.enterChild('c1');
      await flushMicrotasks();
      http.expectOne(`${API}/children/c1/session`).flush(childResponse());
      await entering;
      expect(storage.value).toBeNull();
      expect(repo.mode()).toBe('child');
    });

    it('logs out from child mode without a password', async () => {
      await inChildMode();
      const out = repo.logout();
      await flushMicrotasks();
      const req = http.expectOne(`${API}/auth/logout`);
      expect(req.request.body).toEqual({ refreshToken: 'child-refresh-1' });
      req.flush(null, { status: 204, statusText: 'No Content' });
      await out;
      expect(repo.mode()).toBeNull();
      expect(storage.value).toBeNull();
    });
  });
});
