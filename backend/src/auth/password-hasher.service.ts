import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

/**
 * scrypt parameters. The OWASP Password Storage Cheat Sheet lists equivalent scrypt settings; this uses
 * N=2^15, r=8, p=3 (32 MiB per derivation), the variant suited to memory-limited shared hosting.
 * Built into Node.js (OpenSSL): no native npm module, so it runs whatever the host's GLIBC version.
 */
export const SCRYPT_PARAMS = { ln: 15, r: 8, p: 3 } as const;
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
/** Hard memory ceiling for one derivation (needed: 128 * N * r = 32 MiB). */
const MAX_MEMORY = 64 * 1024 * 1024;
/** At most this many derivations run at once (bounded memory: 2 x 32 MiB); the rest wait in line. */
export const MAX_CONCURRENT_HASHES = 2;
/** Bounds accepted when reading stored hashes, so a tampered record can't exhaust the server. */
const LIMITS = { ln: [14, 17], r: [8, 16], p: [1, 8] } as const;

const FORMAT = /^\$scrypt\$v=1\$ln=(\d+),r=(\d+),p=(\d+)\$([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2})$/;

export interface ScryptParams {
  ln: number;
  r: number;
  p: number;
}

interface ParsedHash extends ScryptParams {
  salt: Buffer;
  key: Buffer;
}

/** Versioned, self-describing format: $scrypt$v=1$ln=15,r=8,p=3$<salt base64>$<key base64>. */
export function formatHash(params: ScryptParams, salt: Buffer, key: Buffer): string {
  return `$scrypt$v=1$ln=${params.ln},r=${params.r},p=${params.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export function parseHash(stored: string): ParsedHash | null {
  const match = FORMAT.exec(stored);
  if (!match) return null;
  const [ln, r, p] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const within = (value: number, [min, max]: readonly [number, number]) => value >= min && value <= max;
  if (!within(ln, LIMITS.ln) || !within(r, LIMITS.r) || !within(p, LIMITS.p)) return null;
  const salt = Buffer.from(match[4], 'base64');
  const key = Buffer.from(match[5], 'base64');
  // Exact lengths for v=1: a truncated key would otherwise still match (scrypt output is a prefix stream).
  if (salt.length !== SALT_LENGTH || key.length !== KEY_LENGTH) return null;
  return { ln, r, p, salt, key };
}

function derive(password: string, salt: Buffer, params: ScryptParams, keyLength: number): Promise<Buffer> {
  const options: ScryptOptions = { N: 2 ** params.ln, r: params.r, p: params.p, maxmem: MAX_MEMORY };
  return new Promise((resolve, reject) =>
    scrypt(password, salt, keyLength, options, (error, key) => (error ? reject(error) : resolve(key))),
  );
}

/** Small FIFO semaphore that bounds concurrent scrypt derivations. */
export class Limiter {
  private active = 0;
  private readonly queue: (() => void)[] = [];

  constructor(private readonly max: number) {}

  get running(): number {
    return this.active;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((resolve) => this.queue.push(resolve));
    this.active++;
    try {
      return await task();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}

@Injectable()
export class PasswordHasher implements OnModuleInit {
  private readonly logger = new Logger(PasswordHasher.name);
  private readonly limiter = new Limiter(MAX_CONCURRENT_HASHES);
  /** Verified against when the email is unknown, so both paths cost one full derivation. */
  private dummyHash: string;

  /** Startup self-test with the production parameters. Fails fast if scrypt can't run on the host. */
  async onModuleInit(): Promise<void> {
    try {
      this.dummyHash = await this.hash('startup-self-test');
      if (!(await this.verify(this.dummyHash, 'startup-self-test'))) throw new Error('verify mismatch');
      if (await this.verify(this.dummyHash, 'startup-self-test-wrong')) throw new Error('accepted a wrong password');
    } catch (error) {
      this.logger.error(`scrypt self-test failed: ${(error as Error).message}`);
      throw new Error('Password hashing (scrypt) is not available on this host');
    }
  }

  async hash(password: string): Promise<string> {
    const salt = randomBytes(SALT_LENGTH);
    const key = await this.limiter.run(() => derive(password, salt, SCRYPT_PARAMS, KEY_LENGTH));
    return formatHash(SCRYPT_PARAMS, salt, key);
  }

  /**
   * Constant-time comparison (timingSafeEqual). Unknown or malformed formats never match and are logged
   * (only the format prefix, never the hash), so an unsupported record is noticed rather than failing silently.
   */
  async verify(stored: string, password: string): Promise<boolean> {
    const parsed = parseHash(stored);
    if (!parsed) {
      this.logger.warn(`Unsupported password hash format: ${stored.split('$')[1] ?? 'unknown'}`);
      return false;
    }
    try {
      const key = await this.limiter.run(() => derive(password, parsed.salt, parsed, KEY_LENGTH));
      return timingSafeEqual(key, parsed.key);
    } catch {
      return false;
    }
  }

  /** Burns the same work as a real verification (unknown email). Always false. */
  async verifyDummy(password: string): Promise<false> {
    await this.verify(this.dummyHash, password);
    return false;
  }

  /** True when a hash uses other parameters than today's; it is upgraded after the next successful login. */
  needsRehash(stored: string): boolean {
    const parsed = parseHash(stored);
    return !parsed || parsed.ln !== SCRYPT_PARAMS.ln || parsed.r !== SCRYPT_PARAMS.r || parsed.p !== SCRYPT_PARAMS.p;
  }
}
