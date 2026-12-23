import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import type { Connection, Model, Types } from 'mongoose';

import { User, type UserDocument } from './user.schema';

export class EmailTakenError extends Error {
  constructor() {
    super('email_taken');
  }
}

/** Free attempts before throttling starts, first delay, and the cap. */
export const LOGIN_FREE_ATTEMPTS = 5;
export const LOGIN_BASE_DELAY_MS = 30_000;
export const LOGIN_MAX_DELAY_MS = 15 * 60_000;
/** Failures older than this no longer count. */
export const LOGIN_FAILURE_WINDOW_MS = 15 * 60_000;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export interface NewParent {
  name: string;
  email: string;
  passwordHash: string;
  betaAccessAt?: Date | null;
  /** Accepted at registration together with the adult confirmation. */
  termsVersion: string;
}

@Injectable()
export class UsersService implements OnModuleInit {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  /** autoIndex is off in production, so the unique email index is ensured explicitly once connected. */
  onModuleInit(): void {
    this.connection
      .asPromise()
      .then(() => this.users.createIndexes())
      .catch((error: Error) => this.logger.warn(`Could not ensure user indexes: ${error.name}`));
  }

  findById(id: string | Types.ObjectId): Promise<UserDocument | null> {
    return this.users.findById(id).exec();
  }

  /** Includes the password hash and throttling fields; for the login flow only. */
  findForLogin(email: string): Promise<UserDocument | null> {
    return this.users
      .findOne({ email: normalizeEmail(email), deletionRequestedAt: null })
      .select('+passwordHash +failedLoginCount +lastFailedLoginAt +loginLockedUntil')
      .exec();
  }

  /** For password reauthentication (unlock, leaving child mode): hash and throttling fields included. */
  findByIdForLogin(id: string | Types.ObjectId): Promise<UserDocument | null> {
    return this.users
      .findById(id)
      .select('+passwordHash +failedLoginCount +lastFailedLoginAt +loginLockedUntil')
      .exec();
  }

  /** Atomically takes one child slot; false when the parent already has `max` children. */
  async reserveChildSlot(id: Types.ObjectId | string, max: number): Promise<boolean> {
    const result = await this.users
      .updateOne(
        { _id: id, $or: [{ childrenCount: { $lt: max } }, { childrenCount: { $exists: false } }] },
        { $inc: { childrenCount: 1 } },
      )
      .exec();
    return result.modifiedCount === 1;
  }

  async releaseChildSlot(id: Types.ObjectId | string): Promise<void> {
    await this.users.updateOne({ _id: id, childrenCount: { $gt: 0 } }, { $inc: { childrenCount: -1 } }).exec();
  }

  /** Public registration: the role is always `parent`, whatever the caller sends. */
  /** Reserves artwork bytes against the account quota, atomically. False when it would exceed it. */
  async reserveArtworkBytes(id: Types.ObjectId | string, bytes: number, maxBytes: number): Promise<boolean> {
    const result = await this.users
      .updateOne(
        {
          _id: id,
          $or: [{ artworkBytes: { $lte: maxBytes - bytes } }, { artworkBytes: { $exists: false } }],
        },
        { $inc: { artworkBytes: bytes } },
      )
      .exec();
    return result.modifiedCount === 1 && bytes <= maxBytes;
  }

  async releaseArtworkBytes(id: Types.ObjectId | string, bytes: number): Promise<void> {
    await this.users.updateOne({ _id: id }, { $inc: { artworkBytes: -bytes } }).exec();
  }

  async setArtworkBytes(id: Types.ObjectId | string, bytes: number): Promise<void> {
    await this.users.updateOne({ _id: id }, { $set: { artworkBytes: bytes } }).exec();
  }

  /** Account artwork usage in bytes. */
  async artworkBytes(id: Types.ObjectId | string): Promise<number> {
    const user = await this.users.findById(id).select('+artworkBytes').lean<{ artworkBytes?: number }>().exec();
    return user?.artworkBytes ?? 0;
  }

  async allUserIds(): Promise<Types.ObjectId[]> {
    return (await this.users.find({}, { _id: 1 }).lean<{ _id: Types.ObjectId }[]>().exec()).map((u) => u._id);
  }

  async createParent(input: NewParent): Promise<UserDocument> {
    try {
      return await this.users.create({
        name: input.name.trim(),
        email: normalizeEmail(input.email),
        passwordHash: input.passwordHash,
        role: 'parent',
        emailVerifiedAt: null,
        betaAccessAt: input.betaAccessAt ?? null,
        termsVersion: input.termsVersion,
        termsAcceptedAt: new Date(),
        adultConfirmedAt: new Date(),
      });
    } catch (error) {
      if (isDuplicateKey(error)) throw new EmailTakenError();
      throw error;
    }
  }

  /**
   * Atomically counts a failed login and sets the next allowed time:
   * 5 free attempts, then 30 s, 1 min, 2 min, ... capped at 15 min. Old failures (15 min) reset the count.
   */
  async recordFailedLogin(id: Types.ObjectId): Promise<void> {
    const count = {
      $cond: [
        { $lt: [{ $ifNull: ['$lastFailedLoginAt', new Date(0)] }, { $subtract: ['$$NOW', LOGIN_FAILURE_WINDOW_MS] }] },
        1,
        { $add: [{ $ifNull: ['$failedLoginCount', 0] }, 1] },
      ],
    };
    const delay = {
      $cond: [
        { $lte: ['$failedLoginCount', LOGIN_FREE_ATTEMPTS] },
        0,
        {
          $min: [
            LOGIN_MAX_DELAY_MS,
            {
              $multiply: [
                LOGIN_BASE_DELAY_MS,
                { $pow: [2, { $subtract: ['$failedLoginCount', LOGIN_FREE_ATTEMPTS + 1] }] },
              ],
            },
          ],
        },
      ],
    };
    // Native driver: Mongoose would try to cast the pipeline expressions to the schema types.
    await this.users.collection.updateOne({ _id: id }, [
      { $set: { failedLoginCount: count, lastFailedLoginAt: '$$NOW' } },
      { $set: { loginLockedUntil: { $cond: [{ $gt: [delay, 0] }, { $add: ['$$NOW', delay] }, null] } } },
    ]);
  }

  async updatePasswordHash(id: Types.ObjectId, passwordHash: string): Promise<void> {
    await this.users.updateOne({ _id: id }, { $set: { passwordHash } }).exec();
  }

  /** Closed beta: the account redeemed a valid invitation code (kept when codes are rotated). */
  async grantBetaAccess(id: Types.ObjectId): Promise<Date> {
    const at = new Date();
    await this.users.updateOne({ _id: id, betaAccessAt: null }, { $set: { betaAccessAt: at } }).exec();
    return at;
  }

  /** Records acceptance of the current legal documents, and the adult confirmation when it was just given. */
  acceptTerms(
    id: Types.ObjectId | string,
    termsVersion: string,
    adultConfirmed: boolean,
  ): Promise<UserDocument | null> {
    const now = new Date();
    const set: Record<string, unknown> = { termsVersion, termsAcceptedAt: now };
    if (adultConfirmed) set['adultConfirmedAt'] = now;
    return this.users.findByIdAndUpdate(id, { $set: set }, { returnDocument: 'after' }).exec();
  }

  /** An account that can sign in (not being deleted), by email. */
  findActiveByEmail(email: string): Promise<UserDocument | null> {
    return this.users.findOne({ email: normalizeEmail(email), deletionRequestedAt: null }).exec();
  }

  /** First step of account deletion: the account stops working at once (kept until the cleanup is done). */
  async markDeletionRequested(id: Types.ObjectId | string): Promise<void> {
    await this.users
      .updateOne({ _id: id, deletionRequestedAt: null }, { $set: { deletionRequestedAt: new Date() } })
      .exec();
  }

  /** Deletions that were started but not finished (crash, restart) and started before `before`. */
  async pendingDeletionIds(before: Date): Promise<Types.ObjectId[]> {
    const rows = await this.users
      .find({ deletionRequestedAt: { $ne: null, $lte: before } }, { _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return rows.map((row) => row._id);
  }

  /** Last step of account deletion. */
  async deleteAccountRecord(id: Types.ObjectId | string): Promise<void> {
    await this.users.deleteOne({ _id: id }).exec();
  }

  async resetFailedLogins(id: Types.ObjectId): Promise<void> {
    await this.users
      .updateOne({ _id: id }, { $set: { failedLoginCount: 0, lastFailedLoginAt: null, loginLockedUntil: null } })
      .exec();
  }
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}
