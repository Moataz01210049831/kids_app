import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, type HydratedDocument, type Types } from 'mongoose';

/** Predefined avatars (same ids as the app's catalog). */
export const AVATAR_IDS = ['cat', 'girl-2', 'boy', 'girl-1', 'panda'] as const;
export type AvatarId = (typeof AVATAR_IDS)[number];

/** Predefined interests (same ids as the app's catalog). */
export const INTEREST_IDS = ['drawing', 'coloring', 'stories'] as const;
export type InterestId = (typeof INTEREST_IDS)[number];

export const CHILD_STATUSES = ['active', 'inactive'] as const;
export type ChildStatus = (typeof CHILD_STATUSES)[number];

export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 20;

@Schema({ collection: 'children', timestamps: true, versionKey: false })
export class Child {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  parentId: Types.ObjectId;

  @Prop({ type: String, required: true, trim: true, minlength: DISPLAY_NAME_MIN, maxlength: DISPLAY_NAME_MAX })
  displayName: string;

  /**
   * 'YYYY-MM-DD'. Private to the owning parent: never selected unless asked for, and only parent
   * responses include it (child-facing responses carry the computed age at most).
   */
  @Prop({ type: String, required: true, select: false, match: /^\d{4}-\d{2}-\d{2}$/ })
  dateOfBirth: string;

  @Prop({ type: String, required: true, enum: AVATAR_IDS })
  avatarId: AvatarId;

  @Prop({ type: [String], enum: INTEREST_IDS, default: [] })
  interests: InterestId[];

  @Prop({ type: String, required: true, enum: CHILD_STATUSES, default: 'active' })
  status: ChildStatus;

  /** Artworks of this child, reserved atomically (per-child quota). */
  @Prop({ default: 0, select: false })
  artworksCount: number;

  /** Bytes of this child's artwork files (usage per child). */
  @Prop({ default: 0, select: false })
  artworkBytes: number;

  /** Publication requests in the current one-hour window (rate limit, see ChildrenService). */
  @Prop({ type: Date, default: null, select: false })
  publicationWindowAt: Date | null;

  @Prop({ default: 0, select: false })
  publicationWindowCount: number;

  createdAt: Date;
  updatedAt: Date;
}

export type ChildDocument = HydratedDocument<Child>;
export const ChildSchema = SchemaFactory.createForClass(Child);
// Ownership queries ("my children", "my active children") always filter by parent first.
ChildSchema.index({ parentId: 1, status: 1, createdAt: 1 }, { name: 'parent_status' });
