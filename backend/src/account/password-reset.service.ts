import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';

import { PasswordHasher } from '../auth/password-hasher.service';
import { SessionsService } from '../auth/sessions.service';
import type { AppConfigService } from '../config/app-config';
import { UsersService } from '../users/users.service';

import { MailService } from './mail.service';
import { resetCodeMail, passwordChangedMail } from './mail-templates';
import { PasswordReset } from './password-reset.schema';

export const CODE_TTL_MINUTES = 30;
export const MAX_ATTEMPTS = 5;
/** Codes one account can ask for per hour (stops email flooding of someone else's address). */
export const MAX_CODES_PER_HOUR = 3;

export const RESET_ERRORS = { invalidCode: 'invalid_reset_code' } as const;

export function invalidResetCode(): BadRequestException {
  return new BadRequestException({
    message: 'The code is wrong or has expired. Ask for a new one.',
    code: RESET_ERRORS.invalidCode,
  });
}

/**
 * Password recovery with an 8-digit code sent by email (no link: nothing to open, works the same in the
 * app and on the web page). The answer never says whether an email is registered. A correct code sets
 * the new password, ends every session of the account and is deleted.
 */
@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);
  private readonly key: string;

  constructor(
    @InjectModel(PasswordReset.name) private readonly resets: Model<PasswordReset>,
    private readonly users: UsersService,
    private readonly sessions: SessionsService,
    private readonly hasher: PasswordHasher,
    private readonly mail: MailService,
    @Inject(ConfigService) config: AppConfigService,
  ) {
    this.key = config.get('JWT_ACCESS_SECRET', { infer: true });
  }

  /** Always the same outcome for the caller (registered or not); the email goes out in the background. */
  async request(email: string): Promise<void> {
    this.mail.assertAvailable();
    const user = await this.users.findActiveByEmail(email);
    if (!user) return;
    const recent = await this.resets
      .countDocuments({ userId: user._id, createdAt: { $gt: new Date(Date.now() - 60 * 60_000) } })
      .exec();
    if (recent >= MAX_CODES_PER_HOUR) return;
    const code = String(randomInt(0, 100_000_000)).padStart(8, '0');
    // Earlier codes stop working but stay until they expire, so they still count for the hourly limit.
    await this.resets.updateMany({ userId: user._id }, { $set: { attempts: MAX_ATTEMPTS } }).exec();
    await this.resets.create({
      userId: user._id,
      codeHash: this.hash(user._id, code),
      expiresAt: new Date(Date.now() + CODE_TTL_MINUTES * 60_000),
      attempts: 0,
    });
    this.mail.sendInBackground(resetCodeMail(user.email, code, CODE_TTL_MINUTES));
  }

  async reset(email: string, code: string, newPassword: string): Promise<void> {
    const user = await this.users.findActiveByEmail(email);
    if (!user) throw invalidResetCode();
    // One attempt is used up atomically before the code is compared (no parallel guessing).
    const record = await this.resets
      .findOneAndUpdate(
        { userId: user._id, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_ATTEMPTS } },
        { $inc: { attempts: 1 } },
        { sort: { createdAt: -1 }, returnDocument: 'after' },
      )
      .exec();
    if (!record || !this.matches(record.codeHash, this.hash(user._id, code))) throw invalidResetCode();
    await this.resets.deleteMany({ userId: user._id }).exec();
    await this.users.updatePasswordHash(user._id, await this.hasher.hash(newPassword));
    await this.users.resetFailedLogins(user._id);
    await this.sessions.revokeAllForUser(user._id, 'password_reset');
    this.logger.log('Password reset completed');
    this.mail.sendInBackground(passwordChangedMail(user.email));
  }

  deleteForUser(userId: Types.ObjectId | string): Promise<unknown> {
    return this.resets.deleteMany({ userId }).exec();
  }

  private hash(userId: Types.ObjectId, code: string): string {
    return createHmac('sha256', this.key).update(`${userId.toHexString()}:${code}`).digest('hex');
  }

  private matches(stored: string, candidate: string): boolean {
    const a = Buffer.from(stored, 'hex');
    const b = Buffer.from(candidate, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
