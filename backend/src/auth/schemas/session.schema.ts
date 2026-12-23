import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, type HydratedDocument, type Types } from 'mongoose';

import { USER_ROLES, type UserRole } from '../../users/user.schema';

/** How many earlier refresh token hashes are kept to detect reuse of a rotated token. */
export const PREVIOUS_HASHES_KEPT = 20;

/**
 * A device session is always in exactly one mode, enforced by the server on every request:
 * - `parent`: parent tokens are valid (subject to the inactivity lock);
 * - `child`: only restricted child tokens for `childId` are valid; parent tokens are rejected.
 */
export const SESSION_MODES = ['parent', 'child'] as const;
export type SessionMode = (typeof SESSION_MODES)[number];

export type SessionRevokedReason =
  | 'logout'
  | 'logout_all'
  | 'reuse_detected'
  | 'child_deactivated'
  | 'child_deleted'
  | 'account_missing'
  | 'account_deleted'
  | 'password_reset';

/**
 * One login on one device. The refresh token rotates on every use; only SHA-256 hashes are stored.
 * Presenting an already-rotated token (reuse = likely theft) revokes the whole session.
 *
 * Every mode transition (parent → child, sibling switch, child → parent, parent unlock) increments
 * `generation` and replaces the refresh token. Access tokens carry the generation they were issued
 * for, so every token from an earlier mode stops working immediately and never works again.
 */
@Schema({ collection: 'sessions', timestamps: true, versionKey: false })
export class Session {
  @Prop({ type: SchemaTypes.ObjectId, required: true, index: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: true, enum: USER_ROLES })
  role: UserRole;

  @Prop({ type: String, required: true, enum: SESSION_MODES, default: 'parent' })
  mode: SessionMode;

  @Prop({ type: Number, required: true, default: 0 })
  generation: number;

  /** The child using the device while `mode` is `child`; null in parent mode. */
  @Prop({ type: SchemaTypes.ObjectId, default: null })
  childId: Types.ObjectId | null;

  /** Closed beta: the account had redeemed an invitation code when this session started. */
  @Prop({ type: Boolean, default: false })
  betaAccess: boolean;

  /** Last parent activity; the parent area locks after PARENT_IDLE_LOCK_MINUTES without any. */
  @Prop({ type: Date, default: null })
  parentActiveAt: Date | null;

  @Prop({ required: true })
  tokenHash: string;

  @Prop({ type: [String], default: [] })
  previousTokenHashes: string[];

  /** Sliding expiry (REFRESH_TOKEN_TTL_DAYS), never past absoluteExpiresAt. */
  @Prop({ type: Date, required: true })
  expiresAt: Date;

  /** Hard limit (SESSION_MAX_DAYS after login): refreshes can't extend a session past it. */
  @Prop({ type: Date, required: true })
  absoluteExpiresAt: Date;

  @Prop({ type: Date, default: null })
  revokedAt: Date | null;

  @Prop({ type: String, default: null })
  revokedReason: SessionRevokedReason | null;

  @Prop({ type: Date, default: null })
  lastUsedAt: Date | null;

  createdAt: Date;
  updatedAt: Date;
}

export type SessionDocument = HydratedDocument<Session>;
export const SessionSchema = SchemaFactory.createForClass(Session);
// Cleanup only: expiry is always checked explicitly in queries too.
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600, name: 'expired_cleanup' });
// Revoking the sessions of a deactivated or deleted child.
SessionSchema.index(
  { childId: 1 },
  { name: 'child_sessions', partialFilterExpression: { childId: { $type: 'objectId' } } },
);
