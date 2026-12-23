import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';

/**
 * One outstanding password reset code per account. Only a keyed hash of the code is stored; the record
 * expires by itself (TTL index) and is deleted once used.
 */
@Schema({ collection: 'password_resets', timestamps: { createdAt: true, updatedAt: false }, versionKey: false })
export class PasswordReset {
  @Prop({ type: SchemaTypes.ObjectId, required: true, index: true })
  userId: Types.ObjectId;

  /** HMAC-SHA256 of the code (hex). */
  @Prop({ required: true })
  codeHash: string;

  @Prop({ type: Date, required: true })
  expiresAt: Date;

  /** Wrong codes tried against this record (it stops working after MAX_ATTEMPTS). */
  @Prop({ default: 0 })
  attempts: number;

  createdAt: Date;
}

export const PasswordResetSchema = SchemaFactory.createForClass(PasswordReset);
PasswordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'expires_ttl' });
