import { ForbiddenException, HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { type EnvironmentVariables, NodeEnv } from '../config/env.validation';

import { AUTH_ERRORS } from './auth.types';
import { parseHash, PasswordHasher } from './password-hasher.service';

/** Wrong invitation codes allowed per client address in the window, then 429. */
export const INVITE_MAX_FAILURES = 5;
export const INVITE_FAILURE_WINDOW_MS = 15 * 60_000;
const MAX_TRACKED_ADDRESSES = 10_000;

/** Codes are compared case-insensitively and without spaces or dashes ("abcd-1234" = "ABCD1234"). */
export function normalizeInviteCode(code: string): string {
  return code
    .normalize('NFKC')
    .replace(/[\s-]+/g, '')
    .toUpperCase();
}

/**
 * Closed-beta invitation codes. The server only knows scrypt hashes of the valid codes
 * (INVITE_CODE_HASHES); codes are never in the app or the APK. Rotating = new hashes in the
 * environment and a restart. Accounts keep the access they redeemed (users.betaAccessAt).
 */
@Injectable()
export class InviteCodesService {
  private readonly logger = new Logger(InviteCodesService.name);
  readonly required: boolean;
  private readonly hashes: string[];
  private readonly failures = new Map<string, { count: number; since: number }>();

  constructor(
    config: ConfigService<EnvironmentVariables, true>,
    private readonly hasher: PasswordHasher,
  ) {
    const explicit = config.get('INVITE_CODE_REQUIRED', { infer: true });
    this.required = explicit ?? config.get('NODE_ENV', { infer: true }) === NodeEnv.Production;
    this.hashes = (config.get('INVITE_CODE_HASHES', { infer: true }) ?? '')
      .split(/,(?=\s*\$scrypt\$)/)
      .map((h) => h.trim())
      .filter(Boolean);
    const invalid = this.hashes.filter((h) => !parseHash(h)).length;
    if (invalid > 0)
      throw new Error(`INVITE_CODE_HASHES: ${invalid} value(s) are not valid hashes from npm run invite:hash`);
    if (this.required && this.hashes.length === 0) {
      throw new Error('INVITE_CODE_REQUIRED is on but INVITE_CODE_HASHES is empty');
    }
  }

  /**
   * Checks a code; a wrong one counts against the client address. Throws 400 invalid_invite_code,
   * or 429 invite_code_throttled after INVITE_MAX_FAILURES wrong codes in INVITE_FAILURE_WINDOW_MS.
   */
  async redeem(code: string | undefined, clientAddress: string): Promise<void> {
    const now = Date.now();
    const entry = this.failures.get(clientAddress);
    if (entry && now - entry.since < INVITE_FAILURE_WINDOW_MS && entry.count >= INVITE_MAX_FAILURES) {
      throw new HttpException(
        {
          message: 'Too many wrong invitation codes. Try again later.',
          code: AUTH_ERRORS.inviteCodeThrottled,
          retryAfterSeconds: Math.ceil((entry.since + INVITE_FAILURE_WINDOW_MS - now) / 1000),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (!code) {
      throw new ForbiddenException({ message: 'An invitation code is required', code: AUTH_ERRORS.betaAccessRequired });
    }
    const normalized = normalizeInviteCode(code);
    for (const hash of this.hashes) {
      if (normalized.length >= 6 && (await this.hasher.verify(hash, normalized))) return;
    }
    this.recordFailure(clientAddress, now);
    this.logger.warn('Wrong invitation code');
    throw new HttpException(
      { message: 'This invitation code is not valid', code: AUTH_ERRORS.invalidInviteCode },
      HttpStatus.BAD_REQUEST,
    );
  }

  private recordFailure(address: string, now: number): void {
    const entry = this.failures.get(address);
    if (!entry || now - entry.since >= INVITE_FAILURE_WINDOW_MS) {
      if (this.failures.size >= MAX_TRACKED_ADDRESSES) {
        for (const [key, value] of this.failures) {
          if (now - value.since >= INVITE_FAILURE_WINDOW_MS) this.failures.delete(key);
        }
        if (this.failures.size >= MAX_TRACKED_ADDRESSES) this.failures.clear();
      }
      this.failures.set(address, { count: 1, since: now });
    } else {
      entry.count += 1;
    }
  }
}
