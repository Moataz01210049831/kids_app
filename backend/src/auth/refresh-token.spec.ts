import { Types } from 'mongoose';

import { formatRefreshToken, hashRefreshSecret, newRefreshSecret, parseRefreshToken, sameHash } from './refresh-token';

describe('refresh tokens', () => {
  it('round-trips the session id and a 256-bit secret', () => {
    const id = new Types.ObjectId();
    const secret = newRefreshSecret();
    expect(Buffer.from(secret, 'base64url')).toHaveLength(32);
    const parsed = parseRefreshToken(formatRefreshToken(id, secret));
    expect(parsed?.sessionId.equals(id)).toBe(true);
    expect(parsed?.secret).toBe(secret);
  });

  it('generates unique secrets', () => {
    const set = new Set(Array.from({ length: 100 }, newRefreshSecret));
    expect(set.size).toBe(100);
  });

  it('rejects malformed tokens', () => {
    for (const bad of [
      '',
      'abc',
      'x.y',
      `${'g'.repeat(24)}.${'a'.repeat(43)}`,
      `${'a'.repeat(24)}.${'a'.repeat(42)}`,
    ]) {
      expect(parseRefreshToken(bad)).toBeNull();
    }
  });

  it('stores only a SHA-256 hash and compares in constant time', () => {
    const hash = hashRefreshSecret('secret');
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain('secret');
    expect(sameHash(hash, hashRefreshSecret('secret'))).toBe(true);
    expect(sameHash(hash, hashRefreshSecret('other'))).toBe(false);
  });
});
