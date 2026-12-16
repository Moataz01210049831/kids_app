import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { API_BASE_URL } from '../api/api-config';

import { ACCESS_TOKEN_SOURCE, type AccessTokenSource } from './access-token-source';
import { authInterceptor } from './auth.interceptor';

const API = 'https://api.test/v1';
const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('authInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let tokens: {
    getAccessToken: ReturnType<typeof vi.fn>;
    refreshAccessToken: ReturnType<typeof vi.fn>;
    endSession: ReturnType<typeof vi.fn>;
    isCurrentAccessToken: ReturnType<typeof vi.fn>;
    markParentLocked: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    tokens = {
      getAccessToken: vi.fn().mockResolvedValue('access-1'),
      refreshAccessToken: vi.fn().mockResolvedValue('access-2'),
      endSession: vi.fn().mockResolvedValue(undefined),
      isCurrentAccessToken: vi.fn().mockReturnValue(true),
      markParentLocked: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
        { provide: ACCESS_TOKEN_SOURCE, useValue: tokens as unknown as AccessTokenSource },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('adds the bearer token to API calls only', async () => {
    const api = firstValueFrom(http.get(`${API}/children`));
    await flushMicrotasks();
    const apiReq = backend.expectOne(`${API}/children`);
    expect(apiReq.request.headers.get('Authorization')).toBe('Bearer access-1');

    const other = firstValueFrom(http.get('https://example.com/data'));
    const otherReq = backend.expectOne('https://example.com/data');
    expect(otherReq.request.headers.has('Authorization')).toBe(false);

    const login = firstValueFrom(http.post(`${API}/auth/login`, {}));
    const loginReq = backend.expectOne(`${API}/auth/login`);
    expect(loginReq.request.headers.has('Authorization')).toBe(false);

    for (const req of [apiReq, otherReq, loginReq]) req.flush({});
    await Promise.all([api, other, login]);
  });

  it('refreshes once and retries when the access token expired', async () => {
    const result = firstValueFrom(http.get<{ ok: boolean }>(`${API}/children`));
    await flushMicrotasks();
    backend.expectOne(`${API}/children`).flush({ code: 'token_expired' }, { status: 401, statusText: 'Unauthorized' });
    await flushMicrotasks();
    const retry = backend.expectOne(`${API}/children`);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer access-2');
    retry.flush({ ok: true });
    expect(await result).toEqual({ ok: true });
    expect(tokens.refreshAccessToken).toHaveBeenCalledTimes(1);
  });

  it('signs out and opens the login screen when the session was revoked', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const result = firstValueFrom(http.get(`${API}/children`)).catch((e: unknown) => e);
    await flushMicrotasks();
    backend
      .expectOne(`${API}/children`)
      .flush({ code: 'session_revoked' }, { status: 401, statusText: 'Unauthorized' });
    await result;
    expect(tokens.endSession).toHaveBeenCalled();
    expect(tokens.refreshAccessToken).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/login');
  });

  it('signs out when the refresh fails too', async () => {
    tokens.refreshAccessToken.mockResolvedValue(null);
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const result = firstValueFrom(http.get(`${API}/children`)).catch((e: unknown) => e);
    await flushMicrotasks();
    backend.expectOne(`${API}/children`).flush({ code: 'token_expired' }, { status: 401, statusText: 'Unauthorized' });
    await result;
    expect(tokens.endSession).toHaveBeenCalled();
  });

  it('never sends a token to the child refresh endpoint', async () => {
    const result = firstValueFrom(http.post(`${API}/child-session/refresh`, {}));
    const req = backend.expectOne(`${API}/child-session/refresh`);
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
    await result;
  });

  it('marks the parent area locked (without signing out) on 401 parent_locked', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const result = firstValueFrom(http.get(`${API}/children`)).catch((e: unknown) => e);
    await flushMicrotasks();
    backend.expectOne(`${API}/children`).flush({ code: 'parent_locked' }, { status: 401, statusText: 'Unauthorized' });
    await result;
    expect(tokens.markParentLocked).toHaveBeenCalled();
    expect(tokens.endSession).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('reads the error code from Blob bodies (image requests) before deciding', async () => {
    const result = firstValueFrom(http.get(`${API}/artworks/a1/image`, { responseType: 'blob' }));
    await flushMicrotasks();
    backend
      .expectOne(`${API}/artworks/a1/image`)
      .flush(new Blob([JSON.stringify({ code: 'token_expired' })], { type: 'application/json' }), {
        status: 401,
        statusText: 'Unauthorized',
      });
    await flushMicrotasks();
    await flushMicrotasks();
    const retry = backend.expectOne(`${API}/artworks/a1/image`);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer access-2');
    retry.flush(new Blob(['img']));
    expect(await result).toBeInstanceOf(Blob);
    expect(tokens.endSession).not.toHaveBeenCalled();
  });

  it('retries once with the current token when the request raced a mode switch', async () => {
    tokens.isCurrentAccessToken.mockReturnValue(false);
    tokens.getAccessToken.mockResolvedValueOnce('access-1').mockResolvedValueOnce('child-access-1');
    const result = firstValueFrom(http.get<{ ok: boolean }>(`${API}/child-session/me`));
    await flushMicrotasks();
    backend
      .expectOne(`${API}/child-session/me`)
      .flush({ code: 'session_mode_changed' }, { status: 401, statusText: 'Unauthorized' });
    await flushMicrotasks();
    const retry = backend.expectOne(`${API}/child-session/me`);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer child-access-1');
    retry.flush({ ok: true });
    expect(await result).toEqual({ ok: true });
    expect(tokens.endSession).not.toHaveBeenCalled();
  });
});
