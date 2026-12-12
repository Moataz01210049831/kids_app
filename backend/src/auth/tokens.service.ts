import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Types } from 'mongoose';

import type { EnvironmentVariables } from '../config/env.validation';

import type { AccessTokenClaims, ChildTokenClaims } from './auth.types';
import type { Session } from './schemas/session.schema';

export type VerifiedToken =
  { kind: 'account'; claims: AccessTokenClaims & { gen: number } } | { kind: 'child'; claims: ChildTokenClaims };

export class TokenExpired extends Error {}
export class TokenInvalid extends Error {}

type SessionLike = Pick<Session, 'userId' | 'role' | 'generation' | 'childId'> & { _id: Types.ObjectId };

/**
 * Signs and verifies access tokens. Parent and child tokens share the HS256 secret but have different
 * audiences and token types, and both are checked strictly: a token is accepted as a child token only
 * with the child audience *and* `typ: 'child'`, and as a parent token only with the parent audience
 * *and* `typ: 'access'`.
 */
@Injectable()
export class TokensService {
  readonly accessTtlSeconds: number;
  private readonly parentAudience: string;
  private readonly childAudience: string;

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.accessTtlSeconds = config.get('JWT_ACCESS_TTL_MINUTES', { infer: true }) * 60;
    this.parentAudience = config.get('JWT_AUDIENCE', { infer: true });
    this.childAudience = `${this.parentAudience}:child`;
  }

  signParent(session: SessionLike): Promise<string> {
    const claims: AccessTokenClaims = {
      sub: session.userId.toHexString(),
      role: session.role,
      sid: session._id.toHexString(),
      gen: session.generation,
      typ: 'access',
    };
    return this.jwt.signAsync(claims, { audience: this.parentAudience });
  }

  signChild(session: SessionLike): Promise<string> {
    if (!session.childId) throw new Error('signChild needs a session in child mode');
    const claims: ChildTokenClaims = {
      sub: session.childId.toHexString(),
      pid: session.userId.toHexString(),
      sid: session._id.toHexString(),
      gen: session.generation,
      typ: 'child',
    };
    return this.jwt.signAsync(claims, { audience: this.childAudience });
  }

  async verify(token: string): Promise<VerifiedToken> {
    let payload: Record<string, unknown>;
    try {
      payload = await this.jwt.verifyAsync<Record<string, unknown>>(token, {
        audience: [this.parentAudience, this.childAudience],
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'TokenExpiredError') throw new TokenExpired();
      throw new TokenInvalid();
    }

    const { aud, typ, sub, sid } = payload;
    if (!isObjectId(sub) || !isObjectId(sid)) throw new TokenInvalid();

    if (aud === this.parentAudience && typ === 'access') {
      // Tokens issued before Phase 3 carry no generation: they belong to generation 0.
      const gen = payload.gen ?? 0;
      if (!isGeneration(gen) || typeof payload.role !== 'string') throw new TokenInvalid();
      return { kind: 'account', claims: { ...(payload as unknown as AccessTokenClaims), gen } };
    }
    if (aud === this.childAudience && typ === 'child') {
      if (!isObjectId(payload.pid) || !isGeneration(payload.gen)) throw new TokenInvalid();
      return { kind: 'child', claims: payload as unknown as ChildTokenClaims };
    }
    throw new TokenInvalid();
  }
}

function isObjectId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{24}$/.test(value) && Types.ObjectId.isValid(value);
}

function isGeneration(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}
