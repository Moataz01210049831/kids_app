import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { Types } from 'mongoose';

/**
 * Refresh tokens are `<sessionId>.<secret>`: the id finds the session in one indexed read, the 256-bit
 * secret proves possession. Only sha256(secret) is stored.
 */
export interface ParsedRefreshToken {
  sessionId: Types.ObjectId;
  secret: string;
}

export function newRefreshSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function formatRefreshToken(sessionId: Types.ObjectId, secret: string): string {
  return `${sessionId.toHexString()}.${secret}`;
}

export function parseRefreshToken(token: string): ParsedRefreshToken | null {
  const match = /^([a-f0-9]{24})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match || !Types.ObjectId.isValid(match[1])) return null;
  return { sessionId: new Types.ObjectId(match[1]), secret: match[2] };
}

export function hashRefreshSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

export function sameHash(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
