import { randomBytes, scryptSync } from 'node:crypto';

import {
  Limiter,
  MAX_CONCURRENT_HASHES,
  PasswordHasher,
  SCRYPT_PARAMS,
  formatHash,
  parseHash,
} from './password-hasher.service';

describe('PasswordHasher (scrypt)', () => {
  let hasher: PasswordHasher;

  beforeAll(async () => {
    hasher = new PasswordHasher();
    await hasher.onModuleInit(); // self-test
  });

  it('stores algorithm, version, parameters, a 16-byte salt and a 32-byte key', async () => {
    const hash = await hasher.hash('correct horse');
    expect(hash).toMatch(/^\$scrypt\$v=1\$ln=15,r=8,p=3\$[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=$/);
    const parsed = parseHash(hash)!;
    expect(parsed.salt).toHaveLength(16);
    expect(parsed.key).toHaveLength(32);
    expect(hash).not.toContain('correct horse');
  });

  it('uses a fresh random salt every time', async () => {
    const [a, b] = await Promise.all([hasher.hash('same'), hasher.hash('same')]);
    expect(a).not.toBe(b);
    expect(parseHash(a)!.salt.equals(parseHash(b)!.salt)).toBe(false);
  });

  it('verifies the right password and rejects others', async () => {
    const hash = await hasher.hash('كلمة سر عربية 123');
    expect(await hasher.verify(hash, 'كلمة سر عربية 123')).toBe(true);
    expect(await hasher.verify(hash, 'كلمة سر عربية 124')).toBe(false);
    expect(await hasher.verify(hash, '')).toBe(false);
  });

  it('matches an independent scrypt computation (format is portable)', async () => {
    const salt = randomBytes(16);
    const key = scryptSync('portable', salt, 32, { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
    expect(await hasher.verify(formatHash(SCRYPT_PARAMS, salt, key), 'portable')).toBe(true);
  });

  it('never matches unknown, malformed or tampered hashes', async () => {
    const good = await hasher.hash('pw');
    const bad = [
      '',
      'plain-text',
      '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
      good.replace('v=1', 'v=2'),
      good.replace('ln=15', 'ln=30'), // would need gigabytes: refused before deriving
      good.replace('ln=15', 'ln=10'), // too weak to accept
      good.replace('p=3', 'p=99'),
      good.slice(0, -10),
    ];
    for (const stored of bad) expect(await hasher.verify(stored, 'pw')).toBe(false);
  });

  it('flags hashes with other parameters for upgrade', async () => {
    expect(hasher.needsRehash(await hasher.hash('pw'))).toBe(false);
    const salt = randomBytes(16);
    expect(hasher.needsRehash(formatHash({ ln: 14, r: 8, p: 1 }, salt, randomBytes(32)))).toBe(true);
    expect(hasher.needsRehash('$argon2id$whatever')).toBe(true);
  });

  it('spends real work on the dummy verification (unknown emails)', async () => {
    const start = performance.now();
    await expect(hasher.verifyDummy('anything')).resolves.toBe(false);
    expect(performance.now() - start).toBeGreaterThan(5);
  });

  it('runs at most two derivations at once', async () => {
    const limiter = new Limiter(MAX_CONCURRENT_HASHES);
    let peak = 0;
    const task = () =>
      limiter.run(async () => {
        peak = Math.max(peak, limiter.running);
        await new Promise((resolve) => setTimeout(resolve, 5));
      });
    await Promise.all(Array.from({ length: 8 }, task));
    expect(MAX_CONCURRENT_HASHES).toBe(2);
    expect(peak).toBe(2);
    expect(limiter.running).toBe(0);
  });

  it('keeps working when a derivation fails', async () => {
    const limiter = new Limiter(1);
    await expect(limiter.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(limiter.run(async () => 'next')).resolves.toBe('next');
  });
});
