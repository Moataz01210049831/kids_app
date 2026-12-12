import { randomUUID } from 'node:crypto';

import type { NextFunction, Response } from 'express';

import type { AppRequest } from '../http-request';

const SAFE_ID = /^[A-Za-z0-9-]{8,64}$/;

/** Gives every request an id (kept from X-Request-Id when well-formed) and echoes it back. */
export function requestIdMiddleware(req: AppRequest, res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id');
  req.id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
}
