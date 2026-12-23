import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';

import type { AccountPrincipal, ChildPrincipal } from '../../auth/auth.types';
import { childInactive, ChildrenService } from '../../children/children.service';
import type { EnvironmentVariables } from '../../config/env.validation';
import { hasCurrentTerms, termsAcceptanceRequired } from '../../legal/terms';
import { UsersService } from '../../users/users.service';
import {
  Artwork,
  type ArtworkDocument,
  PUBLICATION_NOTICE_VERSION,
  type PublicationState,
  type RejectionReason,
} from '../artwork.schema';
import { artworkNotFound } from '../artworks.service';
import type {
  ApproveDto,
  DecisionDto,
  PublicationEventDto,
  PublicationSummaryDto,
  RejectDto,
} from '../dto/artwork.dto';

import { type Transition, transitionPipeline } from './publication-transitions';

export const PUBLICATION_ERRORS = {
  invalidState: 'invalid_state',
  contentChanged: 'content_changed',
  staleDecision: 'stale_decision',
  blocked: 'publication_blocked',
  rateLimited: 'publication_rate_limited',
  noticeOutdated: 'notice_outdated',
} as const;

/** States a child can ask to publish from. */
const REQUESTABLE: PublicationState[] = ['private', 'rejected', 'unpublished'];

/**
 * The publication lifecycle. Every change is one compare-and-set update (see publication-transitions):
 * the filter holds the ownership and the expected state, revision and content version, so a stale or
 * concurrent request changes nothing and gets a 409 that says why.
 */
@Injectable()
export class PublicationService {
  private readonly logger = new Logger(PublicationService.name);
  private readonly requestsPerHour: number;

  constructor(
    @InjectModel(Artwork.name) private readonly artworks: Model<Artwork>,
    private readonly children: ChildrenService,
    private readonly users: UsersService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.requestsPerHour = config.get('PUBLICATION_REQUESTS_PER_HOUR', { infer: true });
  }

  // ---------- Child ----------

  async request(child: ChildPrincipal, artworkId: string): Promise<ArtworkDocument> {
    const filter = this.childFilter(child, artworkId);
    await this.assertParentAcceptedTerms(child.parentId);
    if (!(await this.children.consumePublicationRequest(child.childId, this.requestsPerHour))) {
      throw new HttpException(
        {
          message: 'Too many publication requests. Try again later.',
          code: PUBLICATION_ERRORS.rateLimited,
          retryAfterSeconds: 3600,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const now = new Date();
    const updated = await this.apply(
      { ...filter, 'publication.state': { $in: REQUESTABLE }, 'publication.blocked': false },
      {
        action: 'request',
        actor: 'child',
        to: 'pending',
        set: { requestedAt: now, decidedAt: null, rejectionReason: null },
        at: now,
      },
    );
    if (updated) return updated;
    await this.children.refundPublicationRequest(child.childId);
    throw await this.whyNot(filter);
  }

  async withdraw(child: ChildPrincipal, artworkId: string): Promise<ArtworkDocument> {
    const filter = this.childFilter(child, artworkId);
    const updated = await this.apply(
      { ...filter, 'publication.state': 'pending' },
      { action: 'withdraw', actor: 'child', to: 'private', set: { requestedAt: null } },
    );
    return updated ?? Promise.reject(await this.whyNot(filter));
  }

  // ---------- Parent ----------

  /** Publishes at once. The decision must match the revision and content the parent saw. */
  async approve(account: AccountPrincipal, artworkId: string, decision: ApproveDto): Promise<ArtworkDocument> {
    if (decision.noticeVersion !== PUBLICATION_NOTICE_VERSION) {
      throw new BadRequestException({
        message: 'Please read the current privacy notice before approving',
        code: PUBLICATION_ERRORS.noticeOutdated,
      });
    }
    await this.assertParentAcceptedTerms(account.userId);
    const filter = this.parentFilter(account, artworkId);
    const current = await this.artworks.findOne(filter, { childId: 1 }).lean().exec();
    if (!current) throw artworkNotFound();
    // A deactivated child's artworks can't be shared (checked on the child record itself).
    if (!(await this.children.isActive(current.childId))) throw childInactive();
    const now = new Date();
    const updated = await this.apply(this.decisionFilter(filter, decision), {
      action: 'approve',
      actor: 'parent',
      to: 'published',
      set: { decidedAt: now, publishedAt: now, unpublishedAt: null, unpublishedBy: null, rejectionReason: null },
      noticeVersion: decision.noticeVersion,
      at: now,
    });
    if (updated) {
      this.logger.log(`Artwork ${artworkId} published by its parent`);
      return updated;
    }
    throw await this.whyNot(filter, decision);
  }

  async reject(account: AccountPrincipal, artworkId: string, decision: RejectDto): Promise<ArtworkDocument> {
    const filter = this.parentFilter(account, artworkId);
    const now = new Date();
    const updated = await this.apply(this.decisionFilter(filter, decision), {
      action: 'reject',
      actor: 'parent',
      to: 'rejected',
      set: { decidedAt: now, rejectionReason: decision.reason satisfies RejectionReason },
      reason: decision.reason,
      at: now,
    });
    return updated ?? Promise.reject(await this.whyNot(filter, decision));
  }

  /** Withdraws consent: always allowed on a published artwork, whatever revision the screen showed. */
  async unpublish(account: AccountPrincipal, artworkId: string): Promise<ArtworkDocument> {
    const filter = this.parentFilter(account, artworkId);
    const updated = await this.apply(
      { ...filter, 'publication.state': 'published' },
      {
        action: 'unpublish',
        actor: 'parent',
        to: 'unpublished',
        set: { unpublishedAt: new Date(), unpublishedBy: 'parent' },
      },
    );
    return updated ?? Promise.reject(await this.whyNot(filter));
  }

  async history(account: AccountPrincipal, artworkId: string): Promise<PublicationEventDto[]> {
    const artwork = await this.artworks
      .findOne(this.parentFilter(account, artworkId), { 'publication.history': 1 })
      .lean()
      .exec();
    if (!artwork) throw artworkNotFound();
    return (artwork.publication?.history ?? []).map((e) => ({
      action: e.action,
      from: e.from,
      to: e.to,
      actor: e.actor,
      reason: e.reason ?? null,
      contentVersion: e.contentVersion,
      revision: e.revision,
      noticeVersion: e.noticeVersion ?? null,
      at: e.at.toISOString(),
    }));
  }

  /** Per child: artworks in each state, and reactions received on what is published now. */
  async summary(parentId: string): Promise<PublicationSummaryDto> {
    const rows = await this.artworks
      .aggregate<{ _id: { child: Types.ObjectId; state: PublicationState }; n: number; reactions: number }>([
        { $match: { parentId: new Types.ObjectId(parentId) } },
        {
          $group: {
            _id: { child: '$childId', state: '$publication.state' },
            n: { $sum: 1 },
            reactions: { $sum: { $cond: [{ $eq: ['$publication.state', 'published'] }, '$reactionTotal', 0] } },
          },
        },
      ])
      .exec();
    const byChild = new Map<string, PublicationSummaryDto['children'][number]>();
    for (const row of rows) {
      const id = row._id.child.toHexString();
      const entry = byChild.get(id) ?? { childId: id, states: {}, reactionsReceived: 0 };
      entry.states[row._id.state ?? 'private'] = (entry.states[row._id.state ?? 'private'] ?? 0) + row.n;
      entry.reactionsReceived += row.reactions;
      byChild.set(id, entry);
    }
    return { children: [...byChild.values()] };
  }

  // ---------- Operator ----------

  /** Emergency removal: out of Explore at once, and it can never be published again. */
  async operatorRemove(artworkId: string): Promise<ArtworkDocument> {
    const filter = idFilter(artworkId);
    const shared = { $in: ['$publication.state', ['published', 'pending']] };
    const updated = await this.artworks
      .findOneAndUpdate(
        { ...filter, 'publication.blocked': false },
        [
          // Evaluated on the state before the transition below changes it.
          {
            $set: {
              'publication.blocked': true,
              'publication.unpublishedBy': { $cond: [shared, 'operator', '$publication.unpublishedBy'] },
              'publication.unpublishedAt': { $cond: [shared, { $literal: new Date() }, '$publication.unpublishedAt'] },
            },
          },
          ...transitionPipeline({
            action: 'operator_remove',
            actor: 'operator',
            to: { $cond: [shared, 'unpublished', '$publication.state'] },
          }),
        ],
        { returnDocument: 'after', updatePipeline: true },
      )
      .exec();
    if (updated) {
      this.logger.warn(`Artwork ${artworkId} removed by the operator`);
      return updated;
    }
    const existing = await this.artworks.findOne(filter).exec();
    if (!existing) throw artworkNotFound();
    return existing; // already blocked
  }

  /** Lifts the block (the artwork stays unpublished; the child can ask again). */
  async operatorRestore(artworkId: string): Promise<ArtworkDocument> {
    const filter = idFilter(artworkId);
    const updated = await this.apply(
      { ...filter, 'publication.blocked': true },
      {
        action: 'operator_restore',
        actor: 'operator',
        to: { $ifNull: ['$publication.state', 'private'] },
        set: { blocked: false },
      },
    );
    if (updated) {
      this.logger.warn(`Artwork ${artworkId} unblocked by the operator`);
      return updated;
    }
    const existing = await this.artworks.findOne(filter).exec();
    if (!existing) throw artworkNotFound();
    return existing;
  }

  // ---------- helpers ----------

  /** Sharing (asking to publish, publishing) needs the family account to have accepted the current Terms. */
  private async assertParentAcceptedTerms(parentId: string): Promise<void> {
    const parent = await this.users.findById(parentId);
    if (!parent || !hasCurrentTerms(parent)) throw termsAcceptanceRequired();
  }

  private async apply(filter: Record<string, unknown>, transition: Transition): Promise<ArtworkDocument | null> {
    return this.artworks
      .findOneAndUpdate(filter, transitionPipeline(transition), { returnDocument: 'after', updatePipeline: true })
      .exec();
  }

  private decisionFilter(filter: Record<string, unknown>, decision: DecisionDto): Record<string, unknown> {
    return {
      ...filter,
      'publication.state': 'pending',
      'publication.blocked': false,
      'publication.revision': decision.revision,
      'publication.contentVersion': decision.contentVersion,
    };
  }

  private childFilter(child: ChildPrincipal, artworkId: string): Record<string, unknown> {
    return {
      ...idFilter(artworkId),
      childId: new Types.ObjectId(child.childId),
      parentId: new Types.ObjectId(child.parentId),
    };
  }

  private parentFilter(account: AccountPrincipal, artworkId: string): Record<string, unknown> {
    return { ...idFilter(artworkId), parentId: new Types.ObjectId(account.userId) };
  }

  /** Explains why a compare-and-set update matched nothing. */
  private async whyNot(filter: Record<string, unknown>, decision?: DecisionDto): Promise<HttpException> {
    const artwork = await this.artworks.findOne(filter, { publication: 1 }).lean().exec();
    if (!artwork) return artworkNotFound();
    const p = artwork.publication;
    if (p?.blocked) {
      return new ConflictException({
        message: 'This artwork was removed and can no longer be published',
        code: PUBLICATION_ERRORS.blocked,
        state: p.state,
      });
    }
    if (decision && p?.state === 'pending') {
      if (p.contentVersion !== decision.contentVersion) {
        return new ConflictException({
          message: 'The artwork was changed. Review it again.',
          code: PUBLICATION_ERRORS.contentChanged,
          state: p.state,
        });
      }
      if (p.revision !== decision.revision) {
        return new ConflictException({
          message: 'This request changed meanwhile. Review it again.',
          code: PUBLICATION_ERRORS.staleDecision,
          state: p.state,
        });
      }
    }
    return new ConflictException({
      message: 'Not possible in the artwork’s current state',
      code: PUBLICATION_ERRORS.invalidState,
      state: p?.state ?? 'private',
    });
  }
}

function idFilter(artworkId: string): { _id: Types.ObjectId } {
  if (!Types.ObjectId.isValid(artworkId)) throw artworkNotFound();
  return { _id: new Types.ObjectId(artworkId) };
}
