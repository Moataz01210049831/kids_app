import { createHash, timingSafeEqual } from 'node:crypto';

import { type CanActivate, type ExecutionContext, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

import type { EnvironmentVariables } from '../../config/env.validation';

export const OPERATOR_KEY_HEADER = 'x-operator-key';

/**
 * The operator endpoints (no dashboard; used with Postman). They need the operator key in the
 * X-Operator-Key header; the server keeps only its sha256 (OPERATOR_KEY_HASH). Without that variable,
 * or with a wrong key, the routes answer 404 as if they did not exist.
 */
@Injectable()
export class OperatorKeyGuard implements CanActivate {
  private readonly logger = new Logger(OperatorKeyGuard.name);
  private readonly expected: Buffer | null;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    const hash = config.get('OPERATOR_KEY_HASH', { infer: true });
    this.expected = hash ? Buffer.from(hash, 'hex') : null;
  }

  canActivate(context: ExecutionContext): boolean {
    if (!this.expected) throw new NotFoundException();
    const header = context.switchToHttp().getRequest<Request>().headers[OPERATOR_KEY_HEADER];
    const key = typeof header === 'string' ? header : '';
    const actual = createHash('sha256').update(key, 'utf8').digest();
    if (key.length < 24 || !timingSafeEqual(actual, this.expected)) {
      this.logger.warn('Operator request with a missing or wrong key');
      throw new NotFoundException();
    }
    return true;
  }
}
