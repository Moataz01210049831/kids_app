import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import type { Connection, Model, Types } from 'mongoose';

import type { EnvironmentVariables } from '../config/env.validation';
import type { UserRole } from '../users/user.schema';

import { formatRefreshToken, hashRefreshSecret, newRefreshSecret, parseRefreshToken } from './refresh-token';
import {
  PREVIOUS_HASHES_KEPT,
  Session,
  type SessionDocument,
  type SessionMode,
  type SessionRevokedReason,
} from './schemas/session.schema';

export class InvalidRefreshTokenError extends Error {
  constructor() {
    super('invalid_refresh_token');
  }
}

export class RefreshTokenReusedError extends Error {
  constructor() {
    super('refresh_token_reused');
  }
}

export interface IssuedSession {
  session: SessionDocument;
  refreshToken: string;
}

/** The state a transition starts from: it only applies if the session is still exactly in it. */
export interface SessionState {
  sessionId: string;
  mode: SessionMode;
  generation: number;
}

export interface TransitionTarget {
  mode: SessionMode;
  childId: Types.ObjectId | string | null;
}

/** Parent activity is written at most this often (the lock works in minutes). */
const ACTIVITY_WRITE_INTERVAL_MS = 30_000;
const DAY_MS = 24 * 3600 * 1000;

@Injectable()
export class SessionsService implements OnModuleInit {
  private readonly logger = new Logger(SessionsService.name);
  private readonly ttlMs: number;
  private readonly maxMs: number;
  private readonly idleLockMs: number;

  constructor(
    @InjectModel(Session.name) private readonly sessions: Model<Session>,
    @InjectConnection() private readonly connection: Connection,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.ttlMs = config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true }) * DAY_MS;
    this.maxMs = config.get('SESSION_MAX_DAYS', { infer: true }) * DAY_MS;
    this.idleLockMs = config.get('PARENT_IDLE_LOCK_MINUTES', { infer: true }) * 60_000;
  }

  get idleLockSeconds(): number {
    return this.idleLockMs / 1000;
  }

  onModuleInit(): void {
    this.connection
      .asPromise()
      .then(async () => {
        await this.sessions.createIndexes();
        await this.upgradeLegacySessions();
      })
      .catch((error: Error) => this.logger.warn(`Could not prepare the sessions collection: ${error.name}`));
  }

  /**
   * Phase 2 sessions have no mode, generation or hard limit: they become parent sessions (generation 0)
   * that are locked (a password unlocks the parent area) and end SESSION_MAX_DAYS after their login.
   * Idempotent; only touches documents without `mode`.
   */
  private async upgradeLegacySessions(): Promise<void> {
    // Native driver: Mongoose would try to cast the pipeline expressions to the schema types.
    const result = await this.sessions.collection.updateMany({ mode: { $exists: false } }, [
      {
        $set: {
          mode: 'parent',
          generation: 0,
          childId: null,
          parentActiveAt: null,
          absoluteExpiresAt: { $add: [{ $ifNull: ['$createdAt', '$$NOW'] }, this.maxMs] },
        },
      },
    ]);
    if (result.modifiedCount > 0) this.logger.log(`Upgraded ${result.modifiedCount} session(s) to session modes`);
  }

  async create(userId: Types.ObjectId, role: UserRole, betaAccess = false): Promise<IssuedSession> {
    const secret = newRefreshSecret();
    const now = Date.now();
    const absoluteExpiresAt = new Date(now + this.maxMs);
    const session = await this.sessions.create({
      userId,
      role,
      mode: 'parent',
      generation: 0,
      childId: null,
      parentActiveAt: new Date(now),
      betaAccess,
      tokenHash: hashRefreshSecret(secret),
      previousTokenHashes: [],
      expiresAt: new Date(Math.min(now + this.ttlMs, absoluteExpiresAt.getTime())),
      absoluteExpiresAt,
      lastUsedAt: new Date(now),
    });
    return { session, refreshToken: formatRefreshToken(session._id, secret) };
  }

  /**
   * Atomic rotation, only for a session in `mode`: the update only matches while the presented token
   * is the *current* one, so two concurrent refreshes can never both succeed, and a token can never
   * refresh into another mode (a child refresh token can't obtain parent tokens, nor the reverse).
   * A token that was already rotated *within the current mode* is treated as stolen and revokes the
   * session. Expiry, the hard limit and revocation are checked in the query (not left to the TTL index).
   */
  async rotate(refreshToken: string, mode: SessionMode): Promise<IssuedSession> {
    const parsed = parseRefreshToken(refreshToken);
    if (!parsed) throw new InvalidRefreshTokenError();
    const presented = hashRefreshSecret(parsed.secret);
    const now = new Date();

    // The hard limit never changes, so reading it first is safe.
    const current = await this.sessions.findById(parsed.sessionId).select('absoluteExpiresAt').lean().exec();
    if (!current) throw new InvalidRefreshTokenError();
    const expiresAt = new Date(Math.min(now.getTime() + this.ttlMs, current.absoluteExpiresAt.getTime()));

    const secret = newRefreshSecret();
    const rotated = await this.sessions
      .findOneAndUpdate(
        { _id: parsed.sessionId, tokenHash: presented, mode, ...this.liveFilter(now) },
        {
          $set: { tokenHash: hashRefreshSecret(secret), lastUsedAt: now, expiresAt },
          $push: { previousTokenHashes: { $each: [presented], $slice: -PREVIOUS_HASHES_KEPT } },
        },
        { returnDocument: 'after' },
      )
      .exec();
    if (rotated) return { session: rotated, refreshToken: formatRefreshToken(rotated._id, secret) };

    const reused = await this.sessions
      .updateOne(
        { _id: parsed.sessionId, previousTokenHashes: presented, revokedAt: null },
        { $set: { revokedAt: now, revokedReason: 'reuse_detected' } },
      )
      .exec();
    if (reused.modifiedCount > 0) {
      this.logger.warn(`Refresh token reuse detected; session ${parsed.sessionId.toHexString()} revoked`);
      throw new RefreshTokenReusedError();
    }
    throw new InvalidRefreshTokenError();
  }

  /**
   * Moves a session to another mode (or to a new generation of the same mode) in one atomic update.
   * It only applies while the session is still live and exactly in `from` (mode and generation), so of
   * two concurrent transitions at most one wins; the other gets null and must not issue anything.
   *
   * The refresh token is replaced and the reuse history cleared: every refresh and access token of the
   * earlier generation stops working (a stale one is rejected as invalid, never treated as reuse, so a
   * refresh that was in flight during the transition can't end the new session).
   */
  async transition(from: SessionState, to: TransitionTarget): Promise<IssuedSession | null> {
    const now = new Date();
    const secret = newRefreshSecret();
    const $set: Record<string, unknown> = {
      mode: to.mode,
      childId: to.childId,
      tokenHash: hashRefreshSecret(secret),
      previousTokenHashes: [],
      lastUsedAt: now,
    };
    // Entering parent mode means the password was just verified: the parent area starts unlocked.
    if (to.mode === 'parent') $set.parentActiveAt = now;

    const session = await this.sessions
      .findOneAndUpdate(
        { _id: from.sessionId, mode: from.mode, generation: from.generation, ...this.liveFilter(now) },
        { $set, $inc: { generation: 1 } },
        { returnDocument: 'after' },
      )
      .exec();
    return session ? { session, refreshToken: formatRefreshToken(session._id, secret) } : null;
  }

  /** The session if it is live (not revoked, not expired, within its hard limit). */
  findLive(sessionId: string): Promise<(Session & { _id: Types.ObjectId }) | null> {
    return this.sessions
      .findOne({ _id: sessionId, ...this.liveFilter(new Date()) })
      .lean()
      .exec();
  }

  isParentLocked(session: Pick<Session, 'parentActiveAt'>, now = Date.now()): boolean {
    const at = session.parentActiveAt?.getTime();
    return at === undefined || now - at > this.idleLockMs;
  }

  /** Records parent activity (throttled to one write per 30 s). Only for an unlocked parent session. */
  async touchParentActivity(session: Pick<Session, 'parentActiveAt'> & SessionState, now = Date.now()) {
    const at = session.parentActiveAt?.getTime() ?? 0;
    if (now - at < ACTIVITY_WRITE_INTERVAL_MS) return;
    await this.sessions
      .updateOne(
        {
          _id: session.sessionId,
          mode: 'parent',
          generation: session.generation,
          revokedAt: null,
          // Never revive a session that has meanwhile locked.
          parentActiveAt: { $gte: new Date(now - this.idleLockMs) },
        },
        { $set: { parentActiveAt: new Date(now) } },
      )
      .exec();
  }

  /** Locks the parent area now (the parent handed the device over). Idempotent. */
  async lockParent(state: SessionState): Promise<void> {
    await this.sessions
      .updateOne(
        { _id: state.sessionId, mode: 'parent', generation: state.generation, revokedAt: null },
        { $set: { parentActiveAt: null } },
      )
      .exec();
  }

  /** Logout: revokes the session the token belongs to (either mode). Idempotent; unknown tokens are ignored. */
  async revokeByToken(refreshToken: string): Promise<void> {
    const parsed = parseRefreshToken(refreshToken);
    if (!parsed) return;
    const hash = hashRefreshSecret(parsed.secret);
    await this.sessions
      .updateOne(
        { _id: parsed.sessionId, revokedAt: null, $or: [{ tokenHash: hash }, { previousTokenHashes: hash }] },
        { $set: { revokedAt: new Date(), revokedReason: 'logout' } },
      )
      .exec();
  }

  async revoke(sessionId: string | Types.ObjectId, reason: SessionRevokedReason): Promise<void> {
    await this.sessions
      .updateOne({ _id: sessionId, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: reason } })
      .exec();
  }

  /** Every session of the account, in parent and child mode alike. */
  async revokeAllForUser(userId: Types.ObjectId | string, reason: SessionRevokedReason = 'logout_all') {
    const result = await this.sessions
      .updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: reason } })
      .exec();
    return result.modifiedCount;
  }

  /** Account deletion: the session records go too (they were revoked first). */
  async deleteAllForUser(userId: Types.ObjectId | string): Promise<number> {
    return (await this.sessions.deleteMany({ userId }).exec()).deletedCount;
  }

  /** Every device currently in child mode for this child (it was deactivated or deleted). */
  async revokeForChild(childId: Types.ObjectId | string, reason: 'child_deactivated' | 'child_deleted') {
    const result = await this.sessions
      .updateMany(
        { childId, mode: 'child', revokedAt: null },
        { $set: { revokedAt: new Date(), revokedReason: reason } },
      )
      .exec();
    return result.modifiedCount;
  }

  private liveFilter(now: Date) {
    return { revokedAt: null, expiresAt: { $gt: now }, absoluteExpiresAt: { $gt: now } };
  }
}
