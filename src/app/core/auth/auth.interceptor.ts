import { HttpErrorResponse, type HttpInterceptorFn, type HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, from, switchMap, throwError } from 'rxjs';

import { API_BASE_URL } from '../api/api-config';
import { APP_ROUTES } from '../constants/app-brand';

import { ACCESS_TOKEN_SOURCE } from './access-token-source';

/** Endpoints that must never carry or trigger a token refresh. */
const PUBLIC_AUTH_PATHS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout', '/child-session/refresh'];

const withBearer = (req: HttpRequest<unknown>, token: string | null) =>
  token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

/**
 * Adds the access token of the current mode to calls to our API (and only our API), refreshes it when it
 * expired, and retries once. Authorization itself is always decided by the server:
 * - 401 parent_locked: the parent area locked for inactivity → the app asks for the password;
 * - a 401 for a token that is no longer current (the request raced a mode switch) → retried once with
 *   the current token;
 * - any other 401: the server ended the session → sign out locally and go to the login screen.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const api = inject(API_BASE_URL);
  const source = inject(ACCESS_TOKEN_SOURCE, { optional: true });
  if (!source || !req.url.startsWith(`${api}/`) || PUBLIC_AUTH_PATHS.some((p) => req.url.startsWith(api + p))) {
    return next(req);
  }
  const tokens = source;
  const router = inject(Router);

  const signedOut = (error: unknown) =>
    from(tokens.endSession()).pipe(
      switchMap(() => {
        void router.navigateByUrl(APP_ROUTES.login);
        return throwError(() => error);
      }),
    );

  let used: string | null = null;
  return from(tokens.getAccessToken()).pipe(
    switchMap((token) => {
      used = token;
      return next(withBearer(req, token));
    }),
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse) || error.status !== 401) return throwError(() => error);
      return from(errorCode(error)).pipe(switchMap((code) => on401(error, code)));
    }),
  );

  function on401(error: HttpErrorResponse, code: string | undefined) {
    if (code === 'parent_locked') {
      tokens.markParentLocked();
      return throwError(() => error);
    }
    if (code === 'token_expired') {
      return from(tokens.refreshAccessToken()).pipe(
        switchMap((fresh) => (fresh ? next(withBearer(req, fresh)) : signedOut(error))),
      );
    }
    if (used && !tokens.isCurrentAccessToken(used)) {
      return from(tokens.getAccessToken()).pipe(
        switchMap((current) => (current ? next(withBearer(req, current)) : throwError(() => error))),
      );
    }
    return signedOut(error);
  }
};

/**
 * The error's machine-readable code. Blob requests (artwork images) get their JSON error body as a
 * Blob, which must be read first: otherwise an expired token would look like an ended session.
 */
export async function errorCode(error: HttpErrorResponse): Promise<string | undefined> {
  const body: unknown = error.error;
  if (typeof Blob !== 'undefined' && body instanceof Blob) {
    try {
      return (JSON.parse(await body.text()) as { code?: string }).code;
    } catch {
      return undefined;
    }
  }
  return (body as { code?: string } | null)?.code;
}
