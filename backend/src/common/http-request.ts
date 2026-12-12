import type { Request } from 'express';

/** Express request with the id assigned by requestIdMiddleware. */
export interface AppRequest extends Request {
  id?: string;
}
