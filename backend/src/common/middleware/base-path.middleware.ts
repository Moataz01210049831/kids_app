import type { NextFunction, Request, Response } from 'express';

/**
 * Removes the mount prefix (e.g. /creativity-api) from the URL when present.
 *
 * Depending on the cPanel setup, LiteSpeed/Passenger either forwards `/creativity-api/v1/health`
 * unchanged or strips the prefix to `/v1/health`. Normalizing here makes both work.
 */
export function stripBasePath(url: string, basePath: string): string {
  if (!basePath) return url;
  if (url === basePath) return '/';
  if (url.startsWith(`${basePath}/`) || url.startsWith(`${basePath}?`)) {
    const rest = url.slice(basePath.length);
    return rest.startsWith('?') ? `/${rest}` : rest;
  }
  return url;
}

export function basePathMiddleware(basePath: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    req.url = stripBasePath(req.url, basePath);
    next();
  };
}
