import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, Types } from 'mongoose';

import { INTEREST_IDS, type InterestId } from '../children/child.schema';

/** Same ids as the app's catalog (and as child interests). */
export const ARTWORK_CATEGORIES = INTEREST_IDS;
export type ArtworkCategory = InterestId;

/**
 * Publication lifecycle (Phase 5). One field, `publication.state`, replaces the reserved Phase 4 fields
 * (visibility / parentApproval / moderation):
 *   private → pending (child asks) → published (parent approves) | rejected (parent declines)
 *   pending → private (child withdraws); published → unpublished (parent, or operator removal)
 *   published/pending + content edit → pending (a new approval is needed)
 */
export const PUBLICATION_STATES = ['private', 'pending', 'published', 'rejected', 'unpublished'] as const;
export type PublicationState = (typeof PUBLICATION_STATES)[number];

/** Predefined reasons a parent can give when declining (the child sees a friendly Arabic text). */
export const REJECTION_REASONS = ['unclear_image', 'personal_info', 'not_suitable', 'needs_finishing'] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

export const PUBLICATION_ACTIONS = [
  'request',
  'withdraw',
  'approve',
  'reject',
  'unpublish',
  'edit',
  'operator_remove',
  'operator_restore',
] as const;
export type PublicationAction = (typeof PUBLICATION_ACTIONS)[number];
export const PUBLICATION_ACTORS = ['child', 'parent', 'operator'] as const;
export type PublicationActor = (typeof PUBLICATION_ACTORS)[number];

/** The reaction types the app offers (same ids as the app's catalog). */
export const REACTION_TYPES = ['love', 'colors', 'star', 'artist', 'wow', 'keep-going'] as const;
export type ReactionType = (typeof REACTION_TYPES)[number];

/** Version of the privacy notice the parent acknowledges before approving (stored in the history). */
export const PUBLICATION_NOTICE_VERSION = 1;
/** History entries kept per artwork (oldest dropped first). */
export const PUBLICATION_HISTORY_MAX = 100;

export const ARTWORK_TITLE_MAX = 40;
export const ARTWORK_DESCRIPTION_MAX = 200;

/** One stored image file. `key` is relative to the storage root, never an absolute path. */
@Schema({ _id: false, versionKey: false })
export class StoredImage {
  @Prop({ required: true })
  key: string;

  @Prop({ required: true, min: 1 })
  width: number;

  @Prop({ required: true, min: 1 })
  height: number;

  @Prop({ required: true, min: 1 })
  bytes: number;

  @Prop({ type: String, required: true, enum: ['image/webp'] })
  mimeType: 'image/webp';
}
const StoredImageSchema = SchemaFactory.createForClass(StoredImage);

/** One entry of the publication history (append-only, written in the same update as the state). */
@Schema({ _id: false, versionKey: false })
export class PublicationEvent {
  @Prop({ type: String, required: true, enum: PUBLICATION_ACTIONS })
  action: PublicationAction;

  @Prop({ type: String, required: true, enum: PUBLICATION_STATES })
  from: PublicationState;

  @Prop({ type: String, required: true, enum: PUBLICATION_STATES })
  to: PublicationState;

  @Prop({ type: String, required: true, enum: PUBLICATION_ACTORS })
  actor: PublicationActor;

  @Prop({ type: String, default: null })
  reason: RejectionReason | null;

  @Prop({ type: Number, required: true })
  contentVersion: number;

  @Prop({ type: Number, required: true })
  revision: number;

  /** Approvals only: the privacy notice version the parent acknowledged. */
  @Prop({ type: Number, default: null })
  noticeVersion: number | null;

  @Prop({ type: Date, required: true })
  at: Date;
}
const PublicationEventSchema = SchemaFactory.createForClass(PublicationEvent);

@Schema({ _id: false, versionKey: false })
export class Publication {
  @Prop({ type: String, required: true, enum: PUBLICATION_STATES, default: 'private' })
  state: PublicationState;

  /**
   * Incremented by every transition and every content edit. Parent decisions must name the revision
   * they were made on, so a decision taken on an outdated screen can never override a newer one.
   */
  @Prop({ type: Number, required: true, default: 0 })
  revision: number;

  /** Incremented by every edit of title / description / category. */
  @Prop({ type: Number, required: true, default: 1 })
  contentVersion: number;

  @Prop({ type: Date, default: null }) requestedAt: Date | null;
  @Prop({ type: Date, default: null }) decidedAt: Date | null;
  @Prop({ type: Date, default: null }) publishedAt: Date | null;
  @Prop({ type: Date, default: null }) unpublishedAt: Date | null;

  @Prop({ type: String, enum: [...REJECTION_REASONS, null], default: null })
  rejectionReason: RejectionReason | null;

  @Prop({ type: String, enum: ['parent', 'operator', null], default: null })
  unpublishedBy: 'parent' | 'operator' | null;

  /** Removed by the operator: can't be published again (by a request, an edit or an approval). */
  @Prop({ type: Boolean, required: true, default: false })
  blocked: boolean;

  @Prop({ type: [PublicationEventSchema], default: [] })
  history: PublicationEvent[];
}
export const PublicationSchema = SchemaFactory.createForClass(Publication);

@Schema({ _id: false, versionKey: false })
export class ReactionCounts {
  @Prop({ type: Number, default: 0, min: 0 }) love: number;
  @Prop({ type: Number, default: 0, min: 0 }) colors: number;
  @Prop({ type: Number, default: 0, min: 0 }) star: number;
  @Prop({ type: Number, default: 0, min: 0 }) artist: number;
  @Prop({ type: Number, default: 0, min: 0 }) wow: number;
  @Prop({ type: Number, default: 0, min: 0 }) 'keep-going': number;
}
const ReactionCountsSchema = SchemaFactory.createForClass(ReactionCounts);

/**
 * A child's artwork. Ownership (childId, parentId) always comes from the authenticated session, never
 * from the request. New artworks are private; only the owning parent's approval publishes them.
 */
@Schema({ collection: 'artworks', timestamps: true, versionKey: false })
export class Artwork {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  childId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  parentId: Types.ObjectId;

  @Prop({ type: String, required: true, trim: true, minlength: 1, maxlength: ARTWORK_TITLE_MAX })
  title: string;

  @Prop({ type: String, default: '', trim: true, maxlength: ARTWORK_DESCRIPTION_MAX })
  description: string;

  @Prop({ type: String, required: true, enum: ARTWORK_CATEGORIES })
  category: ArtworkCategory;

  @Prop({ type: StoredImageSchema, required: true })
  image: StoredImage;

  @Prop({ type: StoredImageSchema, required: true })
  thumbnail: StoredImage;

  /** The format detected from the uploaded file's content (the file itself is not kept). */
  @Prop({ type: String, required: true, enum: ['image/jpeg', 'image/png', 'image/webp'] })
  originalMimeType: string;

  @Prop({ type: PublicationSchema, required: true, default: () => ({}) })
  publication: Publication;

  /**
   * Copy of the child's status, kept in step by the children hooks so the Explore feed can filter with
   * an index. Never trusted alone: every shared read also checks the child record itself.
   */
  @Prop({ type: Boolean, required: true, default: true })
  childActive: boolean;

  /**
   * Reaction counts: a cache of the artwork_reactions collection (the source of truth), written only
   * by ReactionsService.sync with a sequence check so that a stale recount never overwrites a newer one.
   */
  @Prop({ type: ReactionCountsSchema, required: true, default: () => ({}) })
  reactions: ReactionCounts;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  reactionTotal: number;

  /** Incremented by every reaction change (see ReactionsService.sync). */
  @Prop({ type: Number, required: true, default: 0 })
  reactionSeq: number;

  /** The reactionSeq the stored counts were computed for. */
  @Prop({ type: Number, required: true, default: 0 })
  reactionCountedSeq: number;

  /** Client-generated UUID: a retried upload returns the artwork created by the first attempt. */
  @Prop({ type: String, required: true, match: /^[0-9a-f-]{36}$/i })
  clientUploadId: string;

  createdAt: Date;
  updatedAt: Date;
}

export type ArtworkDocument = HydratedDocument<Artwork>;
export const ArtworkSchema = SchemaFactory.createForClass(Artwork);

ArtworkSchema.index({ childId: 1, createdAt: -1, _id: -1 }, { name: 'child_gallery' });
ArtworkSchema.index({ parentId: 1, createdAt: -1, _id: -1 }, { name: 'parent_gallery' });
ArtworkSchema.index({ childId: 1, clientUploadId: 1 }, { unique: true, name: 'upload_idempotency' });
ArtworkSchema.index({ parentId: 1, 'publication.state': 1, createdAt: -1, _id: -1 }, { name: 'parent_by_state' });
// Explore feed: partial indexes (published artworks only) so they stay small on Atlas M0.
const PUBLISHED = { partialFilterExpression: { 'publication.state': 'published' } };
ArtworkSchema.index(
  { childActive: 1, 'publication.publishedAt': -1, _id: -1 },
  { ...PUBLISHED, name: 'explore_recent' },
);
ArtworkSchema.index(
  { childActive: 1, category: 1, 'publication.publishedAt': -1, _id: -1 },
  { ...PUBLISHED, name: 'explore_recent_category' },
);
ArtworkSchema.index(
  { childActive: 1, reactionTotal: -1, 'publication.publishedAt': -1, _id: -1 },
  { ...PUBLISHED, name: 'explore_popular' },
);
ArtworkSchema.index(
  { childActive: 1, category: 1, reactionTotal: -1, 'publication.publishedAt': -1, _id: -1 },
  { ...PUBLISHED, name: 'explore_popular_category' },
);

/** One child's reaction of one type on one artwork. The source of truth for reaction counts. */
@Schema({ collection: 'artwork_reactions', versionKey: false, timestamps: { createdAt: true, updatedAt: false } })
export class ArtworkReaction {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  artworkId: Types.ObjectId;

  /** The child who reacted. */
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  childId: Types.ObjectId;

  @Prop({ type: String, required: true, enum: REACTION_TYPES })
  type: ReactionType;

  createdAt: Date;
}
export const ArtworkReactionSchema = SchemaFactory.createForClass(ArtworkReaction);
// The database itself refuses a second identical reaction (also under concurrent requests).
ArtworkReactionSchema.index({ artworkId: 1, childId: 1, type: 1 }, { unique: true, name: 'one_per_type' });
ArtworkReactionSchema.index({ childId: 1 }, { name: 'by_child' });

export const REPORT_REASONS = ['inappropriate', 'personal_info', 'scary', 'not_artwork', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** A child's report of a published artwork. One per child and artwork. */
@Schema({ collection: 'artwork_reports', versionKey: false, timestamps: { createdAt: true, updatedAt: false } })
export class ArtworkReport {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  artworkId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  reporterChildId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  reporterParentId: Types.ObjectId;

  @Prop({ type: String, required: true, enum: REPORT_REASONS })
  reason: ReportReason;

  createdAt: Date;
}
export const ArtworkReportSchema = SchemaFactory.createForClass(ArtworkReport);
ArtworkReportSchema.index({ artworkId: 1, reporterChildId: 1 }, { unique: true, name: 'one_per_reporter' });
ArtworkReportSchema.index({ reporterChildId: 1, createdAt: -1 }, { name: 'by_reporter' });

/** Artworks a child chose not to see in their own Explore feed. */
@Schema({ collection: 'artwork_hides', versionKey: false, timestamps: { createdAt: true, updatedAt: false } })
export class ArtworkHide {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  childId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  artworkId: Types.ObjectId;

  createdAt: Date;
}
export const ArtworkHideSchema = SchemaFactory.createForClass(ArtworkHide);
ArtworkHideSchema.index({ childId: 1, artworkId: 1 }, { unique: true, name: 'one_per_child' });
ArtworkHideSchema.index({ artworkId: 1 }, { name: 'by_artwork' });

/**
 * An artist a child chose not to see: none of that artist's artworks appear for this child any more.
 * Only the viewer's parent can lift it (parent settings). The artist is never told.
 */
@Schema({ collection: 'artist_blocks', versionKey: false, timestamps: { createdAt: true, updatedAt: false } })
export class ArtistBlock {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  childId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  parentId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  blockedChildId: Types.ObjectId;

  createdAt: Date;
}
export const ArtistBlockSchema = SchemaFactory.createForClass(ArtistBlock);
ArtistBlockSchema.index({ childId: 1, blockedChildId: 1 }, { unique: true, name: 'one_per_artist' });
ArtistBlockSchema.index({ parentId: 1, createdAt: -1 }, { name: 'by_parent' });
ArtistBlockSchema.index({ blockedChildId: 1 }, { name: 'by_artist' });

/** A child's report of an artist (from one of their artworks). One per child and artist. */
@Schema({ collection: 'artist_reports', versionKey: false, timestamps: { createdAt: true, updatedAt: false } })
export class ArtistReport {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  artistChildId: Types.ObjectId;

  /** The artwork the report was sent from (context for the operator). */
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  artworkId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  reporterChildId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  reporterParentId: Types.ObjectId;

  @Prop({ type: String, required: true, enum: REPORT_REASONS })
  reason: ReportReason;

  createdAt: Date;
}
export const ArtistReportSchema = SchemaFactory.createForClass(ArtistReport);
ArtistReportSchema.index({ artistChildId: 1, reporterChildId: 1 }, { unique: true, name: 'one_per_reporter' });
ArtistReportSchema.index({ reporterChildId: 1, createdAt: -1 }, { name: 'by_reporter' });

/** Single-document counters (the global storage total). */
@Schema({ collection: 'counters', versionKey: false })
export class Counter {
  @Prop({ type: String, required: true })
  _id: string;

  @Prop({ type: Number, required: true, default: 0 })
  value: number;
}
export const CounterSchema = SchemaFactory.createForClass(Counter);
export const ARTWORK_STORAGE_COUNTER = 'artwork_storage_bytes';
