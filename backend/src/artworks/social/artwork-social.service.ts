import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  type OnModuleInit,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type Connection, type Model, Types } from 'mongoose';

import type { ChildPrincipal } from '../../auth/auth.types';
import { ChildrenService } from '../../children/children.service';
import {
  Artwork,
  ArtworkHide,
  ArtworkReaction,
  ArtworkReport,
  REACTION_TYPES,
  type ReactionCounts,
  type ReactionType,
  type ReportReason,
} from '../artwork.schema';

/** Error codes of reactions, reports and hides. */
export const SOCIAL_ERRORS = {
  ownArtwork: 'own_artwork',
  reportLimit: 'report_rate_limited',
  hideLimit: 'hide_limit_reached',
} as const;

/** Reports one child can send per 24 hours. */
export const REPORTS_PER_DAY = 10;
/** Artworks one child can hide from their feed. */
export const MAX_HIDDEN = 500;

export type SharedArtwork = Pick<
  Artwork,
  'childId' | 'parentId' | 'title' | 'description' | 'category' | 'image' | 'thumbnail' | 'publication'
> &
  Pick<Artwork, 'reactions' | 'reactionTotal'> & { _id: Types.ObjectId };

export interface ReactionState {
  counts: Partial<Record<ReactionType, number>>;
  total: number;
  mine: ReactionType[];
}

/** Fields read for a shared (published) artwork. Storage keys stay on the server. */
export const SHARED_FIELDS = {
  childId: 1,
  parentId: 1,
  title: 1,
  description: 1,
  category: 1,
  image: 1,
  thumbnail: 1,
  'publication.state': 1,
  'publication.publishedAt': 1,
  reactions: 1,
  reactionTotal: 1,
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

function isDuplicateKey(error: unknown): boolean {
  return (error as { code?: number })?.code === 11000;
}

/**
 * Reactions, reports and hides on published artworks.
 *
 * Reactions: the artwork_reactions collection is the source of truth (one document per child, artwork
 * and type; a unique index refuses duplicates, also under concurrency). The counts stored on the
 * artwork are a cache for sorting by popularity. They are never incremented blindly: after every
 * change they are recounted from the collection (see sync), so they can't drift or go negative.
 */
@Injectable()
export class ArtworkSocialService implements OnModuleInit {
  private readonly logger = new Logger(ArtworkSocialService.name);

  constructor(
    @InjectModel(Artwork.name) private readonly artworks: Model<Artwork>,
    @InjectModel(ArtworkReaction.name) private readonly reactions: Model<ArtworkReaction>,
    @InjectModel(ArtworkReport.name) private readonly reports: Model<ArtworkReport>,
    @InjectModel(ArtworkHide.name) private readonly hides: Model<ArtworkHide>,
    @InjectConnection() private readonly connection: Connection,
    private readonly children: ChildrenService,
  ) {}

  onModuleInit(): void {
    this.connection
      .asPromise()
      .then(() =>
        Promise.all([this.reactions.createIndexes(), this.reports.createIndexes(), this.hides.createIndexes()]),
      )
      .catch((error: Error) => this.logger.warn(`Could not ensure reaction/report indexes: ${error.name}`));
  }

  /**
   * A published artwork that may be shown to other children right now, or null. The child's status
   * is read from the child record itself (not from the artwork's denormalized copy).
   */
  async findShared(artworkId: string): Promise<SharedArtwork | null> {
    if (!Types.ObjectId.isValid(artworkId)) return null;
    const artwork = await this.artworks
      .findOne(
        { _id: new Types.ObjectId(artworkId), 'publication.state': 'published', 'publication.blocked': false },
        SHARED_FIELDS,
      )
      .lean<SharedArtwork>()
      .exec();
    if (!artwork || !(await this.children.isActive(artwork.childId))) return null;
    return artwork;
  }

  // ---------- Reactions ----------

  async addReaction(viewer: ChildPrincipal, artworkId: string, type: ReactionType): Promise<ReactionState | null> {
    const artwork = await this.findShared(artworkId);
    if (!artwork) return null;
    if (artwork.childId.toHexString() === viewer.childId) throw ownArtwork();
    const key = { artworkId: artwork._id, childId: new Types.ObjectId(viewer.childId), type };
    let inserted = false;
    try {
      await this.reactions.create(key);
      inserted = true;
    } catch (error) {
      if (!isDuplicateKey(error)) throw error; // already there: adding again changes nothing
    }
    // Unpublished or deleted while this request ran: take the new reaction back.
    if (inserted && !(await this.findShared(artworkId))) {
      await this.reactions.deleteOne(key).exec();
      await this.sync(artwork._id);
      return null;
    }
    return this.stateAfterChange(artwork._id, viewer.childId);
  }

  async removeReaction(viewer: ChildPrincipal, artworkId: string, type: ReactionType): Promise<ReactionState | null> {
    const artwork = await this.findShared(artworkId);
    if (!artwork) return null;
    await this.reactions
      .deleteOne({ artworkId: artwork._id, childId: new Types.ObjectId(viewer.childId), type })
      .exec();
    return this.stateAfterChange(artwork._id, viewer.childId);
  }

  private async stateAfterChange(artworkId: Types.ObjectId, childId: string): Promise<ReactionState> {
    const counts = (await this.sync(artworkId)) ?? { counts: {}, total: 0 };
    const mine = await this.mineFor(childId, [artworkId]);
    return { ...counts, mine: mine.get(artworkId.toHexString()) ?? [] };
  }

  /**
   * Recounts an artwork's reactions from the collection and stores them, unless a newer recount
   * already did. Each change takes a sequence number first ($inc, atomic); the recount reads the
   * reactions after that; the write only applies if no recount with a higher number was stored. The
   * last writer therefore always counted every change up to its number, so concurrent adds, removes
   * and reconciliation converge on the true counts. Returns null if the artwork is gone.
   */
  async sync(
    artworkId: Types.ObjectId,
  ): Promise<{ counts: Partial<Record<ReactionType, number>>; total: number } | null> {
    const ticket = await this.artworks
      .findOneAndUpdate(
        { _id: artworkId },
        { $inc: { reactionSeq: 1 } },
        { returnDocument: 'after', timestamps: false },
      )
      .select({ reactionSeq: 1 })
      .lean()
      .exec();
    if (!ticket) return null;
    const rows = await this.reactions
      .aggregate<{ _id: ReactionType; n: number }>([
        { $match: { artworkId } },
        { $group: { _id: '$type', n: { $sum: 1 } } },
      ])
      .exec();
    const stored = Object.fromEntries(REACTION_TYPES.map((t) => [t, 0])) as unknown as ReactionCounts;
    const counts: Partial<Record<ReactionType, number>> = {};
    let total = 0;
    for (const row of rows) {
      if (!REACTION_TYPES.includes(row._id)) continue;
      stored[row._id] = row.n;
      counts[row._id] = row.n;
      total += row.n;
    }
    await this.artworks
      .updateOne(
        { _id: artworkId, reactionCountedSeq: { $lt: ticket.reactionSeq } },
        { $set: { reactions: stored, reactionTotal: total, reactionCountedSeq: ticket.reactionSeq } },
        { timestamps: false },
      )
      .exec();
    return { counts, total };
  }

  /** The reaction types this child sent, per artwork. */
  async mineFor(childId: string, artworkIds: Types.ObjectId[]): Promise<Map<string, ReactionType[]>> {
    const result = new Map<string, ReactionType[]>();
    if (artworkIds.length === 0) return result;
    const rows = await this.reactions
      .find({ childId: new Types.ObjectId(childId), artworkId: { $in: artworkIds } }, { artworkId: 1, type: 1 })
      .lean()
      .exec();
    for (const row of rows) {
      const id = row.artworkId.toHexString();
      result.set(id, [...(result.get(id) ?? []), row.type]);
    }
    return result;
  }

  // ---------- Reports and hides ----------

  /** One report per child and artwork; it also hides the artwork from that child. */
  async report(
    viewer: ChildPrincipal,
    artworkId: string,
    reason: ReportReason,
  ): Promise<{ created: boolean; hidden: boolean } | null> {
    const artwork = await this.findShared(artworkId);
    if (!artwork) return null;
    if (artwork.childId.toHexString() === viewer.childId) throw ownArtwork();
    const reporterChildId = new Types.ObjectId(viewer.childId);
    const already = await this.reports.exists({ artworkId: artwork._id, reporterChildId }).exec();
    let created = false;
    if (!already) {
      const recent = await this.reports
        .countDocuments({ reporterChildId, createdAt: { $gte: new Date(Date.now() - DAY_MS) } })
        .exec();
      if (recent >= REPORTS_PER_DAY) {
        throw new HttpException(
          { message: 'Too many reports today', code: SOCIAL_ERRORS.reportLimit, retryAfterSeconds: 3600 },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      try {
        await this.reports.create({
          artworkId: artwork._id,
          reporterChildId,
          reporterParentId: new Types.ObjectId(viewer.parentId),
          reason,
        });
        created = true;
        this.logger.warn(`Artwork ${artwork._id.toHexString()} reported (${reason})`);
      } catch (error) {
        if (!isDuplicateKey(error)) throw error;
      }
    }
    const hidden = await this.hide(viewer, artwork._id).then(
      () => true,
      () => false,
    );
    return { created, hidden };
  }

  async hide(viewer: ChildPrincipal, artworkId: Types.ObjectId): Promise<void> {
    const childId = new Types.ObjectId(viewer.childId);
    if (await this.hides.exists({ childId, artworkId }).exec()) return;
    if ((await this.hides.countDocuments({ childId }).exec()) >= MAX_HIDDEN) {
      throw new ConflictException({
        message: `At most ${MAX_HIDDEN} hidden artworks`,
        code: SOCIAL_ERRORS.hideLimit,
      });
    }
    await this.hides
      .updateOne({ childId, artworkId }, { $setOnInsert: { childId, artworkId } }, { upsert: true })
      .exec()
      .catch((error: unknown) => {
        if (!isDuplicateKey(error)) throw error;
      });
  }

  async unhide(viewer: ChildPrincipal, artworkId: string): Promise<void> {
    if (!Types.ObjectId.isValid(artworkId)) return;
    await this.hides
      .deleteOne({ childId: new Types.ObjectId(viewer.childId), artworkId: new Types.ObjectId(artworkId) })
      .exec();
  }

  async hiddenIds(childId: string): Promise<Types.ObjectId[]> {
    const rows = await this.hides
      .find({ childId: new Types.ObjectId(childId) }, { artworkId: 1 })
      .sort({ createdAt: -1 })
      .limit(MAX_HIDDEN)
      .lean()
      .exec();
    return rows.map((r) => r.artworkId);
  }

  /** For the operator: most reported first. Reports are never acted on automatically. */
  async reportedArtworks(limit = 50): Promise<
    {
      artworkId: string;
      title: string | null;
      state: string | null;
      blocked: boolean;
      artistNickname: string | null;
      reports: number;
      reasons: Partial<Record<ReportReason, number>>;
      lastReportedAt: string;
    }[]
  > {
    const rows = await this.reports
      .aggregate<{ _id: Types.ObjectId; reports: number; reasons: ReportReason[]; last: Date }>([
        {
          $group: {
            _id: '$artworkId',
            reports: { $sum: 1 },
            reasons: { $push: '$reason' },
            last: { $max: '$createdAt' },
          },
        },
        { $sort: { reports: -1, last: -1 } },
        { $limit: limit },
      ])
      .exec();
    const artworks = await this.artworks
      .find(
        { _id: { $in: rows.map((r) => r._id) } },
        { title: 1, childId: 1, 'publication.state': 1, 'publication.blocked': 1 },
      )
      .lean()
      .exec();
    const byId = new Map(artworks.map((a) => [a._id.toHexString(), a]));
    const profiles = await this.children.publicProfiles(artworks.map((a) => a.childId));
    return rows.map((row) => {
      const artwork = byId.get(row._id.toHexString());
      const reasons: Partial<Record<ReportReason, number>> = {};
      for (const reason of row.reasons) reasons[reason] = (reasons[reason] ?? 0) + 1;
      return {
        artworkId: row._id.toHexString(),
        title: artwork?.title ?? null,
        state: artwork?.publication?.state ?? null,
        blocked: artwork?.publication?.blocked ?? false,
        artistNickname: artwork ? (profiles.get(artwork.childId.toHexString())?.displayName ?? null) : null,
        reports: row.reports,
        reasons,
        lastReportedAt: row.last.toISOString(),
      };
    });
  }

  // ---------- Cleanup ----------

  /** Deleted artworks: their reactions, reports and hides go too. */
  async purgeArtworks(ids: Types.ObjectId[]): Promise<void> {
    if (ids.length === 0) return;
    const filter = { artworkId: { $in: ids } };
    await Promise.all([
      this.reactions.deleteMany(filter).exec(),
      this.reports.deleteMany(filter).exec(),
      this.hides.deleteMany(filter).exec(),
    ]);
  }

  /** Deleted child: everything they did on other artworks goes, and the counts they touched are redone. */
  async purgeChild(childId: Types.ObjectId): Promise<void> {
    const touched = await this.reactions.distinct('artworkId', { childId }).exec();
    await Promise.all([
      this.reactions.deleteMany({ childId }).exec(),
      this.reports.deleteMany({ reporterChildId: childId }).exec(),
      this.hides.deleteMany({ childId }).exec(),
    ]);
    for (const artworkId of touched) await this.sync(artworkId);
  }

  /**
   * Reconciliation (safe while the app runs): removes reactions, reports and hides of artworks or
   * children that no longer exist, then recounts every artwork that has or had reactions.
   */
  async reconcile(): Promise<{ orphanReactions: number; orphanReports: number; recounted: number }> {
    const existingArtworks = async (ids: Types.ObjectId[]) =>
      new Set(
        (
          await this.artworks
            .find({ _id: { $in: ids } }, { _id: 1 })
            .lean()
            .exec()
        ).map((a) => a._id.toHexString()),
      );
    const missing = async (model: Model<ArtworkReaction> | Model<ArtworkReport> | Model<ArtworkHide>) => {
      const ids = await (model as Model<ArtworkReaction>).distinct('artworkId').exec();
      const existing = await existingArtworks(ids);
      return ids.filter((id) => !existing.has(id.toHexString()));
    };

    const goneReactionArtworks = await missing(this.reactions);
    const goneReportArtworks = await missing(this.reports);
    const goneHideArtworks = await missing(this.hides);
    const r1 = await this.reactions.deleteMany({ artworkId: { $in: goneReactionArtworks } }).exec();
    const r2 = await this.reports.deleteMany({ artworkId: { $in: goneReportArtworks } }).exec();
    await this.hides.deleteMany({ artworkId: { $in: goneHideArtworks } }).exec();

    // Reactions by children that were deleted (a crash during the child cascade).
    const reactors = await this.reactions.distinct('childId').exec();
    const live = await this.children.publicProfiles(reactors);
    const goneChildren = reactors.filter((id) => !live.has(id.toHexString()));
    let goneByChildren = 0;
    for (const childId of goneChildren) {
      const touched = await this.reactions.distinct('artworkId', { childId }).exec();
      goneByChildren += (await this.reactions.deleteMany({ childId }).exec()).deletedCount;
      for (const artworkId of touched) await this.sync(artworkId);
    }

    const withReactions = await this.reactions.distinct('artworkId').exec();
    const withCounts = await this.artworks
      .find({ reactionTotal: { $gt: 0 } }, { _id: 1 })
      .lean()
      .exec();
    const toRecount = new Map<string, Types.ObjectId>();
    for (const id of [...withReactions, ...withCounts.map((a) => a._id)]) toRecount.set(id.toHexString(), id);
    for (const id of toRecount.values()) await this.sync(id);
    return {
      orphanReactions: r1.deletedCount + goneByChildren,
      orphanReports: r2.deletedCount,
      recounted: toRecount.size,
    };
  }
}

function ownArtwork(): ForbiddenException {
  return new ForbiddenException({ message: 'Not possible on your own artwork', code: SOCIAL_ERRORS.ownArtwork });
}
