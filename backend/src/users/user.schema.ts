import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

/** Account roles. Public registration only ever creates `parent`; moderators are created by an operator. */
export const USER_ROLES = ['parent', 'moderator'] as const;
export type UserRole = (typeof USER_ROLES)[number];

@Schema({ collection: 'users', timestamps: true, versionKey: false })
export class User {
  /** Normalized (trimmed, lower-case). Unique index below. */
  @Prop({ required: true, maxlength: 254 })
  email: string;

  @Prop({ required: true, trim: true, minlength: 2, maxlength: 60 })
  name: string;

  /** Versioned scrypt string ($scrypt$v=1$ln=..,r=..,p=..$salt$key). Never selected unless requested. */
  @Prop({ required: true, select: false })
  passwordHash: string;

  @Prop({ type: String, required: true, enum: USER_ROLES, default: 'parent' })
  role: UserRole;

  /** Email verification is not implemented yet: stays null (never assumed verified). */
  @Prop({ type: Date, default: null })
  emailVerifiedAt: Date | null;

  /** Closed beta: when this account redeemed a valid invitation code (null = never). */
  @Prop({ type: Date, default: null })
  betaAccessAt: Date | null;

  /** Version of the Terms of Use / Privacy Policy / Community Guidelines this account accepted (null = never). */
  @Prop({ type: String, default: null, maxlength: 20 })
  termsVersion: string | null;

  @Prop({ type: Date, default: null })
  termsAcceptedAt: Date | null;

  /** When the account holder confirmed being an adult (neutral age gate). The birth year itself is never stored. */
  @Prop({ type: Date, default: null })
  adultConfirmedAt: Date | null;

  /**
   * Account deletion started: the account can no longer sign in, and the deletion finishes even after a
   * crash (startup and npm run artworks:reconcile complete it). The record itself is then deleted.
   */
  @Prop({ type: Date, default: null })
  deletionRequestedAt: Date | null;

  // Progressive login throttling (see UsersService.recordFailedLogin).
  @Prop({ default: 0, select: false })
  failedLoginCount: number;

  @Prop({ type: Date, default: null, select: false })
  lastFailedLoginAt: Date | null;

  @Prop({ type: Date, default: null, select: false })
  loginLockedUntil: Date | null;

  /** Child profiles (active or not); reserved atomically so concurrent creates can't pass the limit. */
  @Prop({ default: 0, select: false })
  childrenCount: number;

  /** Bytes of all artwork files of this account (images + thumbnails), reserved atomically (quota). */
  @Prop({ default: 0, select: false })
  artworkBytes: number;

  createdAt: Date;
  updatedAt: Date;
}

export type UserDocument = HydratedDocument<User>;
export const UserSchema = SchemaFactory.createForClass(User);
UserSchema.index({ email: 1 }, { unique: true, name: 'email_unique' });
