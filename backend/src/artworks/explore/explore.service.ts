import { BadRequestException, Injectable, Logger, StreamableFile } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';

import type { ChildPrincipal } from '../../auth/auth.types';
import { ChildrenService } from '../../children/children.service';
import { Artwork, type ArtworkCategory } from '../artwork.schema';
import { artworkNotFound, ArtworksService } from '../artworks.service';
import type { ExploreArtworkDto, ExplorePageDto, ExploreSort } from '../dto/artwork.dto';
import { ArtworkSocialService, SHARED_FIELDS, type SharedArtwork } from '../social/artwork-social.service';
import type { ArtworkFileVariant } from '../storage/artwork-storage';

const DEFAULT_PAGE_SIZE = 20;

interface FeedOptions {
  sort?: ExploreSort;
  category?: ArtworkCategory;
  q?: string;
  cursor?: string;
  limit?: number;
}

interface FeedCursor {
  total?: number;
  publishedAt: Date;
  id: Types.ObjectId;
}

/** Escapes a search text for use inside a regular expression (no regex syntax from users). */
export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Explore: published artworks of all families, as other children see them. Only what ExploreArtworkDto
 * lists ever leaves: nickname and predefined avatar, never ids of the artist, ages or reaction authors.
 *
 * Access is decided on every request from the current records: the artwork must be published (and not
 * blocked) and its child must be active. The child's status is read from the child record itself; the
 * artwork's childActive copy only lets the database index skip inactive children quickly.
 */
@Injectable()
export class ExploreService {
  private readonly logger = new Logger(ExploreService.name);

  constructor(
    @InjectModel(Artwork.name) private readonly artworks: Model<Artwork>,
    private readonly children: ChildrenService,
    private readonly social: ArtworkSocialService,
    private readonly artworksService: ArtworksService,
  ) {}

  async feed(viewer: ChildPrincipal, options: FeedOptions): Promise<ExplorePageDto> {
    const sort = options.sort ?? 'recent';
    const limit = options.limit ?? DEFAULT_PAGE_SIZE;
    const filter: Record<string, unknown> = {
      'publication.state': 'published',
      'publication.blocked': false,
      childActive: true,
    };
    if (options.category) filter.category = options.category;
    if (options.q) filter.title = { $regex: escapeRegex(options.q), $options: 'i' };
    const hidden = await this.social.hiddenIds(viewer.childId);
    if (hidden.length > 0) filter._id = { $nin: hidden };
    const blocked = await this.social.blockedArtistIds(viewer.childId);
    if (blocked.length > 0) filter.childId = { $nin: blocked };
    if (options.cursor) filter.$or = afterCursor(sort, decodeCursor(sort, options.cursor));

    const order: Record<string, 1 | -1> =
      sort === 'popular'
        ? { reactionTotal: -1, 'publication.publishedAt': -1, _id: -1 }
        : { 'publication.publishedAt': -1, _id: -1 };
    const rows = await this.artworks
      .find(filter, SHARED_FIELDS)
      .sort(order)
      .limit(limit + 1)
      .lean<SharedArtwork[]>()
      .exec();
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const nextCursor = rows.length > limit && last ? encodeCursor(sort, last) : null;

    // Check the children themselves; the childActive copy may lag behind (e.g. a crash after a
    // deactivation). Anything not verified is left out, and the copy is repaired.
    const profiles = await this.children.publicProfiles(page.map((a) => a.childId));
    const visible = page.filter((a) => profiles.get(a.childId.toHexString())?.active);
    const stale = page.filter((a) => !profiles.get(a.childId.toHexString())?.active);
    for (const childId of new Set(stale.map((a) => a.childId.toHexString()))) {
      this.logger.warn(`Repairing childActive for child ${childId}`);
      await this.artworksService
        .setChildActive(childId, false)
        .catch((error: Error) => this.logger.warn(`childActive repair failed: ${error.name}`));
    }
    const mine = await this.social.mineFor(
      viewer.childId,
      visible.map((a) => a._id),
    );
    return {
      items: visible.map((a) => {
        const profile = profiles.get(a.childId.toHexString())!;
        return toExploreDto(a, profile, mine.get(a._id.toHexString()) ?? [], viewer);
      }),
      nextCursor,
    };
  }

  async details(viewer: ChildPrincipal, artworkId: string): Promise<ExploreArtworkDto> {
    const artwork = await this.shared(viewer, artworkId);
    const profile = (await this.children.publicProfiles([artwork.childId])).get(artwork.childId.toHexString());
    if (!profile?.active) throw artworkNotFound();
    const mine = await this.social.mineFor(viewer.childId, [artwork._id]);
    return toExploreDto(artwork, profile, mine.get(artwork._id.toHexString()) ?? [], viewer);
  }

  async openImage(viewer: ChildPrincipal, artworkId: string, variant: ArtworkFileVariant): Promise<StreamableFile> {
    return this.artworksService.openStored(await this.shared(viewer, artworkId), variant);
  }

  /** 404 unless the artwork is shared right now and its artist is not blocked by this child. */
  private async shared(viewer: ChildPrincipal, artworkId: string): Promise<SharedArtwork> {
    const artwork = await this.social.findShared(artworkId, viewer);
    if (!artwork) throw artworkNotFound();
    return artwork;
  }
}

function toExploreDto(
  artwork: SharedArtwork,
  profile: { displayName: string; avatarId: string },
  mine: ExploreArtworkDto['reactions']['mine'],
  viewer: ChildPrincipal,
): ExploreArtworkDto {
  const counts: ExploreArtworkDto['reactions']['counts'] = {};
  for (const [type, n] of Object.entries(artwork.reactions ?? {})) {
    if (typeof n === 'number' && n > 0) counts[type as keyof typeof counts] = n;
  }
  return {
    id: artwork._id.toHexString(),
    title: artwork.title,
    description: artwork.description,
    category: artwork.category,
    artist: { nickname: profile.displayName, avatarId: profile.avatarId },
    publishedAt: (artwork.publication.publishedAt ?? new Date(0)).toISOString(),
    image: { width: artwork.image.width, height: artwork.image.height },
    thumbnail: { width: artwork.thumbnail.width, height: artwork.thumbnail.height },
    reactions: { counts, total: artwork.reactionTotal ?? 0, mine },
    isMine: artwork.childId.toHexString() === viewer.childId,
  };
}

// ---------- Cursors ----------

function afterCursor(sort: ExploreSort, c: FeedCursor): Record<string, unknown>[] {
  const byDate = [
    { 'publication.publishedAt': { $lt: c.publishedAt } },
    { 'publication.publishedAt': c.publishedAt, _id: { $lt: c.id } },
  ];
  if (sort === 'recent') return byDate;
  return [{ reactionTotal: { $lt: c.total } }, ...byDate.map((f) => ({ reactionTotal: c.total, ...f }))];
}

function encodeCursor(sort: ExploreSort, artwork: SharedArtwork): string {
  const ms = (artwork.publication.publishedAt ?? new Date(0)).getTime();
  const raw =
    sort === 'popular'
      ? `p.${artwork.reactionTotal ?? 0}.${ms}.${artwork._id.toHexString()}`
      : `r.${ms}.${artwork._id.toHexString()}`;
  return Buffer.from(raw).toString('base64url');
}

function decodeCursor(sort: ExploreSort, cursor: string): FeedCursor {
  const parts = Buffer.from(cursor, 'base64url').toString('utf8').split('.');
  const invalid = () => new BadRequestException({ message: 'Invalid cursor', code: 'invalid_cursor' });
  if (sort === 'recent') {
    const [kind, ms, id] = parts;
    if (parts.length !== 3 || kind !== 'r' || !/^\d{1,15}$/.test(ms) || !Types.ObjectId.isValid(id)) throw invalid();
    return { publishedAt: new Date(Number(ms)), id: new Types.ObjectId(id) };
  }
  const [kind, total, ms, id] = parts;
  if (
    parts.length !== 4 ||
    kind !== 'p' ||
    !/^\d{1,10}$/.test(total) ||
    !/^\d{1,15}$/.test(ms) ||
    !Types.ObjectId.isValid(id)
  ) {
    throw invalid();
  }
  return { total: Number(total), publishedAt: new Date(Number(ms)), id: new Types.ObjectId(id) };
}
