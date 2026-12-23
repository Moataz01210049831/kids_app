import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
  StreamableFile,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type Connection, type Model, Types } from 'mongoose';

import { childInactive, childNotFound, ChildrenService } from '../children/children.service';
import type { EnvironmentVariables } from '../config/env.validation';
import { UsersService } from '../users/users.service';

import {
  Artwork,
  ARTWORK_STORAGE_COUNTER,
  type ArtworkDocument,
  Counter,
  type PublicationState,
  REACTION_TYPES,
  type StoredImage,
} from './artwork.schema';
import type {
  ArtworkDto,
  ArtworkPageDto,
  ArtworkUsageDto,
  CreateArtworkDto,
  PublicationDto,
  ReactionCountsDto,
  UpdateArtworkDto,
} from './dto/artwork.dto';
import {
  ImageProcessingUnavailableError,
  ImageProcessor,
  ImageRejectedError,
  type ProcessedArtworkImage,
} from './images/image-processor';
import { ProcessingBusyError, ProcessingQueue } from './images/processing-queue';
import { editPipeline } from './publication/publication-transitions';
import { ArtworkSocialService } from './social/artwork-social.service';
import {
  ArtworkStorage,
  artworkKey,
  type ArtworkFileVariant,
  parseArtworkKey,
  storagePrefix,
  StoredFileNotFoundError,
  StorageUnavailableError,
} from './storage/artwork-storage';

export const PROCESSING_QUEUE = Symbol('PROCESSING_QUEUE');

const MB = 1024 * 1024;
const DEFAULT_PAGE_SIZE = 20;
const BUSY_RETRY_SECONDS = 10;

export const ARTWORK_ERRORS = {
  notFound: 'artwork_not_found',
  imageMissing: 'artwork_image_missing',
  imageRequired: 'image_required',
  quotaExceeded: 'quota_exceeded',
  serverBusy: 'server_busy',
  storageUnavailable: 'storage_unavailable',
  processingUnavailable: 'image_processing_unavailable',
} as const;

export interface UploadedImageFile {
  buffer: Buffer;
  mimetype?: string;
  size: number;
}

export interface ArtworkOwnerScope {
  /** Child mode: only this child's artworks. */
  childId?: string;
  /** Always set: the account that owns the artworks. */
  parentId: string;
}

type Id = Types.ObjectId | string;

export function artworkNotFound(): NotFoundException {
  return new NotFoundException({ message: 'Artwork not found', code: ARTWORK_ERRORS.notFound });
}

const iso = (date: Date | null | undefined) => (date ? date.toISOString() : null);

export function toPublicationDto(publication: Artwork['publication'] | undefined): PublicationDto {
  const p = publication ?? ({} as Partial<Artwork['publication']>);
  return {
    state: p.state ?? 'private',
    revision: p.revision ?? 0,
    contentVersion: p.contentVersion ?? 1,
    requestedAt: iso(p.requestedAt),
    decidedAt: iso(p.decidedAt),
    publishedAt: iso(p.publishedAt),
    unpublishedAt: iso(p.unpublishedAt),
    rejectionReason: p.rejectionReason ?? null,
    unpublishedBy: p.unpublishedBy ?? null,
    blocked: p.blocked ?? false,
  };
}

/** Non-zero counts only, plus the total. */
export function reactionCounts(artwork: Pick<Artwork, 'reactions' | 'reactionTotal'>): ReactionCountsDto {
  const counts: ReactionCountsDto['counts'] = {};
  for (const type of REACTION_TYPES) {
    const n = artwork.reactions?.[type] ?? 0;
    if (n > 0) counts[type] = n;
  }
  return { counts, total: artwork.reactionTotal ?? 0 };
}

export function toArtworkDto(artwork: ArtworkDocument | (Artwork & { _id: Types.ObjectId })): ArtworkDto {
  const info = (image: StoredImage) => ({
    width: image.width,
    height: image.height,
    bytes: image.bytes,
    mimeType: image.mimeType,
  });
  return {
    id: artwork._id.toHexString(),
    childId: artwork.childId.toHexString(),
    title: artwork.title,
    description: artwork.description ?? '',
    category: artwork.category,
    image: info(artwork.image),
    thumbnail: info(artwork.thumbnail),
    publication: toPublicationDto(artwork.publication),
    reactions: reactionCounts(artwork),
    createdAt: artwork.createdAt.toISOString(),
    updatedAt: artwork.updatedAt.toISOString(),
  };
}

/**
 * Artworks: upload, gallery, metadata, images and deletion.
 *
 * - Ownership is always part of the MongoDB filter ({_id, childId} for a child, {_id, parentId} for a
 *   parent): another child's or another family's artwork is "not found" (404), never "forbidden".
 * - Files are written before the document is inserted, and removed again if the insert fails; whatever
 *   still slips through (a crash between the two) is removed by the orphan sweeper.
 * - Quotas (per child, per account, whole storage) are reserved with atomic conditional updates, so
 *   concurrent uploads can't pass them.
 */
@Injectable()
export class ArtworksService implements OnModuleInit {
  private readonly logger = new Logger(ArtworksService.name);
  private readonly maxPerChild: number;
  private readonly maxBytesPerParent: number;
  private readonly maxStorageBytes: number;

  constructor(
    @InjectModel(Artwork.name) private readonly artworks: Model<Artwork>,
    @InjectModel(Counter.name) private readonly counters: Model<Counter>,
    @InjectConnection() private readonly connection: Connection,
    @Inject(PROCESSING_QUEUE) private readonly queue: ProcessingQueue,
    private readonly processor: ImageProcessor,
    private readonly storage: ArtworkStorage,
    private readonly children: ChildrenService,
    private readonly users: UsersService,
    private readonly social: ArtworkSocialService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.maxPerChild = config.get('ARTWORK_MAX_PER_CHILD', { infer: true });
    this.maxBytesPerParent = config.get('ARTWORK_MAX_MB_PER_PARENT', { infer: true }) * MB;
    this.maxStorageBytes = config.get('ARTWORK_STORAGE_MAX_MB', { infer: true }) * MB;
  }

  onModuleInit(): void {
    this.children.onChildRemoved((parentId, childId) => this.removeAllForChild(parentId, childId));
    this.children.onChildStatusChanged((childId, active) => this.setChildActive(childId, active));
    this.connection
      .asPromise()
      .then(() => this.migrate())
      .then(() => Promise.all([this.artworks.createIndexes(), this.ensureStorageCounter()]))
      .catch((error: Error) => this.logger.warn(`Could not prepare artworks: ${error.name}`));
  }

  /**
   * Phase 4 → 5 (idempotent, at startup): every artwork without a publication state becomes 'private',
   * the reserved Phase 4 fields are dropped and the child status copy is filled in. The native
   * collection is used because Mongoose would strip the unset of fields no longer in the schema.
   */
  async migrate(): Promise<number> {
    const result = await this.artworks.collection.updateMany(
      { publication: { $exists: false } },
      {
        $set: {
          publication: {
            state: 'private',
            revision: 0,
            contentVersion: 1,
            requestedAt: null,
            decidedAt: null,
            publishedAt: null,
            unpublishedAt: null,
            rejectionReason: null,
            unpublishedBy: null,
            blocked: false,
            history: [],
          },
          childActive: true,
          reactions: Object.fromEntries(REACTION_TYPES.map((type) => [type, 0])),
          reactionTotal: 0,
          reactionSeq: 0,
          reactionCountedSeq: 0,
        },
        $unset: { visibility: '', parentApproval: '', moderation: '' },
      },
    );
    if (result.modifiedCount > 0) {
      this.logger.log(`Migrated ${result.modifiedCount} artworks to the publication lifecycle`);
      await this.syncChildActive();
    }
    return result.modifiedCount;
  }

  /** Keeps the denormalized child status in step (best effort: shared reads also check the child). */
  async setChildActive(childId: string, active: boolean): Promise<void> {
    await this.artworks.updateMany({ childId: new Types.ObjectId(childId) }, { $set: { childActive: active } }).exec();
  }

  /** Repairs childActive on every artwork from the children records. Returns how many were wrong. */
  async syncChildActive(): Promise<number> {
    const inactive = await this.children.inactiveChildIds();
    const [off, on] = await Promise.all([
      this.artworks
        .updateMany({ childId: { $in: inactive }, childActive: true }, { $set: { childActive: false } })
        .exec(),
      this.artworks
        .updateMany({ childId: { $nin: inactive }, childActive: false }, { $set: { childActive: true } })
        .exec(),
    ]);
    return off.modifiedCount + on.modifiedCount;
  }

  // ---------- Upload ----------

  /** Returns the artwork and whether it was created now (false: a retry of an earlier upload). */
  async upload(
    owner: { parentId: string; childId: string },
    input: CreateArtworkDto,
    file: UploadedImageFile | undefined,
  ): Promise<{ artwork: ArtworkDto; created: boolean }> {
    if (!file?.buffer?.length) {
      throw new BadRequestException({
        message: 'Attach the artwork image as "image"',
        code: ARTWORK_ERRORS.imageRequired,
      });
    }
    const childId = new Types.ObjectId(owner.childId);
    const parentId = new Types.ObjectId(owner.parentId);

    // A retry of an upload that already succeeded returns that artwork.
    const earlier = await this.artworks.findOne({ childId, clientUploadId: input.clientUploadId }).exec();
    if (earlier) return { artwork: toArtworkDto(earlier), created: false };
    if (!this.storage.isReady()) throw storageUnavailable();

    const processed = await this.processImage(file);
    const bytes = processed.image.bytes + processed.thumbnail.bytes;
    await this.reserveQuota(parentId, owner.childId, bytes);

    const artworkId = new Types.ObjectId();
    const location = { parentId: owner.parentId, childId: owner.childId, artworkId: artworkId.toHexString() };
    const keys = { image: artworkKey(location, 'image'), thumbnail: artworkKey(location, 'thumbnail') };
    const undo = async () => {
      await this.storage
        .deletePrefix(storagePrefix(location.parentId, location.childId, location.artworkId))
        .catch(() => undefined);
      await this.releaseQuota(parentId, owner.childId, bytes);
    };

    try {
      await this.storage.put(keys.image, processed.image.data);
      await this.storage.put(keys.thumbnail, processed.thumbnail.data);
    } catch (error) {
      await undo();
      this.logger.error(`Artwork files could not be written: ${(error as Error).name}`);
      throw storageUnavailable();
    }

    let created: ArtworkDocument;
    try {
      created = await this.artworks.create({
        _id: artworkId,
        childId,
        parentId,
        title: input.title,
        description: input.description ?? '',
        category: input.category,
        image: { key: keys.image, ...imageInfo(processed.image) },
        thumbnail: { key: keys.thumbnail, ...imageInfo(processed.thumbnail) },
        originalMimeType: processed.originalMimeType,
        clientUploadId: input.clientUploadId,
      });
    } catch (error) {
      await undo();
      if ((error as { code?: number }).code === 11000) {
        // The same upload was retried concurrently and the other request won: return its artwork.
        const winner = await this.artworks.findOne({ childId, clientUploadId: input.clientUploadId }).exec();
        if (winner) return { artwork: toArtworkDto(winner), created: false };
      }
      this.logger.error(`Artwork record could not be saved: ${(error as Error).name}`);
      throw new ServiceUnavailableException({
        message: 'The artwork could not be saved. Please try again.',
        code: ARTWORK_ERRORS.storageUnavailable,
      });
    }

    // The child may have been deleted while this upload was in flight (its cascade already ran).
    if (!(await this.children.isChildOf(owner.childId, parentId))) {
      await this.artworks.deleteOne({ _id: artworkId }).exec();
      await undo();
      throw childNotFound();
    }
    this.logger.log(`Artwork ${artworkId.toHexString()} stored (${bytes} bytes)`);
    return { artwork: toArtworkDto(created), created: true };
  }

  private async processImage(file: UploadedImageFile): Promise<ProcessedArtworkImage> {
    try {
      return await this.queue.run(() => this.processor.process(file.buffer, file.mimetype));
    } catch (error) {
      if (error instanceof ImageRejectedError) throw rejection(error);
      if (error instanceof ProcessingBusyError) {
        throw new ServiceUnavailableException({
          message: 'The server is busy. Please try again in a few seconds.',
          code: ARTWORK_ERRORS.serverBusy,
          retryAfterSeconds: BUSY_RETRY_SECONDS,
        });
      }
      if (error instanceof ImageProcessingUnavailableError) {
        throw new ServiceUnavailableException({
          message: 'Image uploads are not available right now.',
          code: ARTWORK_ERRORS.processingUnavailable,
        });
      }
      throw error;
    }
  }

  // ---------- Quotas ----------

  private async reserveQuota(parentId: Types.ObjectId, childId: string, bytes: number): Promise<void> {
    const child = await this.children.reserveArtwork(parentId, childId, bytes, this.maxPerChild);
    if (child === 'inactive') throw childInactive();
    if (child === 'limit') throw quotaExceeded('child', `At most ${this.maxPerChild} artworks per child`);
    if (!(await this.users.reserveArtworkBytes(parentId, bytes, this.maxBytesPerParent))) {
      await this.children.releaseArtwork(childId, bytes);
      throw quotaExceeded('parent', 'The account storage quota is full');
    }
    if (!(await this.reserveStorageBytes(bytes))) {
      await this.children.releaseArtwork(childId, bytes);
      await this.users.releaseArtworkBytes(parentId, bytes);
      throw quotaExceeded('storage', 'The server storage is full');
    }
  }

  private async releaseQuota(
    parentId: Types.ObjectId,
    childId: string | null,
    bytes: number,
    count = 1,
  ): Promise<void> {
    await Promise.all([
      childId ? this.children.releaseArtwork(childId, bytes, count) : Promise.resolve(),
      this.users.releaseArtworkBytes(parentId, bytes),
      this.counters.updateOne({ _id: ARTWORK_STORAGE_COUNTER }, { $inc: { value: -bytes } }).exec(),
    ]).catch((error: Error) => this.logger.error(`Quota release failed: ${error.name}`));
  }

  private async reserveStorageBytes(bytes: number): Promise<boolean> {
    if (bytes > this.maxStorageBytes) return false;
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await this.counters
        .updateOne(
          { _id: ARTWORK_STORAGE_COUNTER, value: { $lte: this.maxStorageBytes - bytes } },
          { $inc: { value: bytes } },
        )
        .exec();
      if (result.modifiedCount === 1) return true;
      if (await this.counters.exists({ _id: ARTWORK_STORAGE_COUNTER }).exec()) return false;
      await this.ensureStorageCounter();
    }
    return false;
  }

  private async ensureStorageCounter(): Promise<void> {
    await this.counters
      .updateOne({ _id: ARTWORK_STORAGE_COUNTER }, { $setOnInsert: { value: 0 } }, { upsert: true })
      .exec()
      .catch((error: { code?: number }) => {
        if (error.code !== 11000) throw error;
      });
  }

  async usage(parentId: string): Promise<ArtworkUsageDto> {
    const [usedBytes, children] = await Promise.all([
      this.users.artworkBytes(parentId),
      this.children.artworkUsage(parentId),
    ]);
    return {
      usedBytes,
      limitBytes: this.maxBytesPerParent,
      maxArtworksPerChild: this.maxPerChild,
      children: children.map((c) => ({
        childId: c._id.toHexString(),
        artworksCount: c.artworksCount ?? 0,
        bytes: c.artworkBytes ?? 0,
      })),
    };
  }

  // ---------- Reads ----------

  /** Newest first; `cursor` is the nextCursor of the previous page. */
  async list(
    scope: ArtworkOwnerScope,
    cursor?: string,
    limit = DEFAULT_PAGE_SIZE,
    state?: PublicationState,
  ): Promise<ArtworkPageDto> {
    const filter: Record<string, unknown> = { parentId: new Types.ObjectId(scope.parentId) };
    if (scope.childId) filter.childId = new Types.ObjectId(scope.childId);
    if (state) filter['publication.state'] = state;
    if (cursor) {
      const after = decodeCursor(cursor);
      filter.$or = [{ createdAt: { $lt: after.createdAt } }, { createdAt: after.createdAt, _id: { $lt: after.id } }];
    }
    const rows = await this.artworks
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1)
      .exec();
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map(toArtworkDto),
      nextCursor: rows.length > limit && last ? encodeCursor(last.createdAt, last._id) : null,
    };
  }

  /** Throws 404 when a parent filters by a child that isn't theirs. */
  async assertChildOf(childId: string, parentId: string): Promise<void> {
    if (!(await this.children.isChildOf(childId, parentId))) throw childNotFound();
  }

  async get(scope: ArtworkOwnerScope, artworkId: string): Promise<ArtworkDocument> {
    if (!Types.ObjectId.isValid(artworkId)) throw artworkNotFound();
    const artwork = await this.artworks.findOne(this.ownedFilter(scope, artworkId)).exec();
    if (!artwork) throw artworkNotFound();
    return artwork;
  }

  /** Ownership is checked in MongoDB first; the file key comes from that document, never from the request. */
  async openImage(scope: ArtworkOwnerScope, artworkId: string, variant: ArtworkFileVariant): Promise<StreamableFile> {
    return this.openStored(await this.get(scope, artworkId), variant);
  }

  /** Streams a file of an artwork whose access was already decided by the caller. */
  async openStored(
    artwork: Pick<Artwork, 'image' | 'thumbnail' | 'childId' | 'parentId'> & { _id: Types.ObjectId },
    variant: ArtworkFileVariant,
  ): Promise<StreamableFile> {
    const stored = variant === 'image' ? artwork.image : artwork.thumbnail;
    const key = parseArtworkKey(stored.key);
    // Defence in depth: the key must point at this artwork's own folder.
    if (
      key.artworkId !== artwork._id.toHexString() ||
      key.childId !== artwork.childId.toHexString() ||
      key.parentId !== artwork.parentId.toHexString()
    ) {
      throw imageMissing();
    }
    try {
      const file = await this.storage.open(stored.key);
      return new StreamableFile(file.stream, { type: 'image/webp', length: file.bytes, disposition: 'inline' });
    } catch (error) {
      if (error instanceof StoredFileNotFoundError) throw imageMissing();
      if (error instanceof StorageUnavailableError) throw storageUnavailable();
      throw error;
    }
  }

  // ---------- Changes ----------

  /**
   * Content edit. In the same atomic update the content version and revision go up, and an artwork
   * that was published or waiting for approval goes (back) to 'pending': it leaves Explore at once and
   * needs a new approval of the new content. The history entry is written in that same update.
   */
  async update(scope: ArtworkOwnerScope, artworkId: string, patch: UpdateArtworkDto): Promise<ArtworkDocument> {
    if (!Types.ObjectId.isValid(artworkId)) throw artworkNotFound();
    const content: Partial<Pick<Artwork, 'title' | 'description' | 'category'>> = {};
    if (patch.title !== undefined) content.title = patch.title;
    if (patch.description !== undefined) content.description = patch.description;
    if (patch.category !== undefined) content.category = patch.category;
    if (Object.keys(content).length === 0) return this.get(scope, artworkId);
    const artwork = await this.artworks
      .findOneAndUpdate(this.ownedFilter(scope, artworkId), editPipeline(content, scope.childId ? 'child' : 'parent'), {
        returnDocument: 'after',
        updatePipeline: true,
      })
      .exec();
    if (!artwork) throw artworkNotFound();
    return artwork;
  }

  /** The record goes first; if the files can't be removed now, the orphan sweeper removes them later. */
  async remove(scope: ArtworkOwnerScope, artworkId: string): Promise<void> {
    if (!Types.ObjectId.isValid(artworkId)) throw artworkNotFound();
    const artwork = await this.artworks.findOneAndDelete(this.ownedFilter(scope, artworkId)).exec();
    if (!artwork) throw artworkNotFound();
    await this.social.purgeArtworks([artwork._id]);
    const bytes = artwork.image.bytes + artwork.thumbnail.bytes;
    await this.releaseQuota(artwork.parentId, artwork.childId.toHexString(), bytes);
    await this.storage
      .deletePrefix(
        storagePrefix(artwork.parentId.toHexString(), artwork.childId.toHexString(), artwork._id.toHexString()),
      )
      .catch((error: NodeJS.ErrnoException) =>
        this.logger.warn(`Artwork files left for the sweeper: ${error.code ?? error.name}`),
      );
  }

  /** Child deleted: all their artworks and files go too (the child's own counters went with the child). */
  async removeAllForChild(parentId: string, childId: string): Promise<void> {
    const filter = { parentId: new Types.ObjectId(parentId), childId: new Types.ObjectId(childId) };
    const totals = await this.artworks
      .aggregate<{ bytes: number; count: number }>([
        { $match: filter },
        { $group: { _id: null, bytes: { $sum: { $add: ['$image.bytes', '$thumbnail.bytes'] } }, count: { $sum: 1 } } },
      ])
      .exec();
    const ids = (await this.artworks.find(filter, { _id: 1 }).lean().exec()).map((a) => a._id);
    await this.artworks.deleteMany(filter).exec();
    // Their reactions, reports and hides, and everything this child did on other artworks.
    await this.social.purgeArtworks(ids);
    await this.social.purgeChild(filter.childId);
    const bytes = totals[0]?.bytes ?? 0;
    if (bytes > 0) await this.releaseQuota(filter.parentId, null, bytes, totals[0]?.count ?? 0);
    await this.storage.deletePrefix(storagePrefix(parentId, childId));
  }

  /**
   * Account deletion: anything of the account left after its children were deleted (a removal hook that
   * failed, or a crash in between), then the account's whole storage folder.
   */
  async removeAllForParent(parentId: string): Promise<void> {
    const childIds = await this.artworks.distinct('childId', { parentId: new Types.ObjectId(parentId) }).exec();
    for (const childId of childIds) await this.removeAllForChild(parentId, String(childId));
    await this.storage.deletePrefix(storagePrefix(parentId));
  }

  /** For the sweeper: does a record exist for these stored files? */
  async recordExists(location: { parentId: string; childId: string; artworkId: string }): Promise<boolean> {
    return (
      (await this.artworks
        .exists({
          _id: location.artworkId,
          parentId: location.parentId,
          childId: location.childId,
        })
        .exec()) !== null
    );
  }

  private ownedFilter(scope: ArtworkOwnerScope, artworkId: string): Record<string, unknown> {
    const filter: Record<string, unknown> = { _id: artworkId, parentId: new Types.ObjectId(scope.parentId) };
    if (scope.childId) filter.childId = new Types.ObjectId(scope.childId);
    return filter;
  }

  // ---------- Reconciliation ----------

  /**
   * Recomputes every usage counter from the artwork records (after a restore or a crash) and reports
   * records whose files are missing. Never deletes records.
   */
  async reconcileCounters(): Promise<{ children: number; accounts: number; totalBytes: number; missingFiles: number }> {
    const perChild = await this.artworks
      .aggregate<{ _id: Types.ObjectId; bytes: number; count: number }>([
        {
          $group: {
            _id: '$childId',
            bytes: { $sum: { $add: ['$image.bytes', '$thumbnail.bytes'] } },
            count: { $sum: 1 },
          },
        },
      ])
      .exec();
    const perParent = await this.artworks
      .aggregate<{ _id: Types.ObjectId; bytes: number }>([
        { $group: { _id: '$parentId', bytes: { $sum: { $add: ['$image.bytes', '$thumbnail.bytes'] } } } },
      ])
      .exec();
    const childTotals = new Map(perChild.map((c) => [c._id.toHexString(), c]));
    const parentTotals = new Map(perParent.map((p) => [p._id.toHexString(), p.bytes]));

    const children = await this.children.allChildIds();
    for (const child of children) {
      const total = childTotals.get(child._id.toHexString());
      await this.children.setArtworkUsage(child._id, total?.count ?? 0, total?.bytes ?? 0);
    }
    const accounts = await this.users.allUserIds();
    for (const id of accounts) await this.users.setArtworkBytes(id, parentTotals.get(id.toHexString()) ?? 0);
    const totalBytes = perParent.reduce((sum, p) => sum + p.bytes, 0);
    await this.counters
      .updateOne({ _id: ARTWORK_STORAGE_COUNTER }, { $set: { value: totalBytes } }, { upsert: true })
      .exec();

    let missingFiles = 0;
    for await (const artwork of this.artworks.find({}, { image: 1, thumbnail: 1 }).cursor()) {
      for (const stored of [artwork.image, artwork.thumbnail]) {
        try {
          const file = await this.storage.open(stored.key);
          file.stream.destroy();
        } catch {
          missingFiles++;
          this.logger.warn(`Artwork ${artwork._id.toHexString()} is missing a file`);
          break;
        }
      }
    }
    return { children: children.length, accounts: accounts.length, totalBytes, missingFiles };
  }
}

function imageInfo(image: { width: number; height: number; bytes: number; mimeType: 'image/webp' }) {
  return { width: image.width, height: image.height, bytes: image.bytes, mimeType: image.mimeType };
}

function rejection(error: ImageRejectedError): HttpException {
  const messages: Record<ImageRejectedError['code'], string> = {
    unsupported_image_type: 'Only JPEG, PNG and WebP images are accepted',
    image_type_mismatch: 'The file content does not match its declared type',
    corrupt_image: 'The image could not be read',
    image_dimensions: 'The image is too small or too large',
  };
  const body = { message: messages[error.code], code: error.code };
  return error.code === 'unsupported_image_type' || error.code === 'image_type_mismatch'
    ? new UnsupportedMediaTypeException(body)
    : new UnprocessableEntityException(body);
}

function quotaExceeded(scope: 'child' | 'parent' | 'storage', message: string): ConflictException {
  return new ConflictException({ message, code: ARTWORK_ERRORS.quotaExceeded, scope });
}

function imageMissing(): NotFoundException {
  return new NotFoundException({ message: 'The image file is not available', code: ARTWORK_ERRORS.imageMissing });
}

function storageUnavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    message: 'Artwork storage is not available right now.',
    code: ARTWORK_ERRORS.storageUnavailable,
  });
}

function encodeCursor(createdAt: Date, id: Types.ObjectId): string {
  return Buffer.from(`${createdAt.getTime()}.${id.toHexString()}`).toString('base64url');
}

function decodeCursor(cursor: string): { createdAt: Date; id: Types.ObjectId } {
  const match = /^(\d{1,15})\.([a-f0-9]{24})$/.exec(Buffer.from(cursor, 'base64url').toString('latin1'));
  if (!match) throw new BadRequestException({ message: 'Invalid cursor', code: 'invalid_cursor' });
  return { createdAt: new Date(Number(match[1])), id: new Types.ObjectId(match[2]) };
}

export type { Id };
