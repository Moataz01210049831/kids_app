import { ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Types, type Connection, type Model } from 'mongoose';

import { CHILD_ERRORS } from '../auth/auth.types';
import { SessionsService } from '../auth/sessions.service';
import type { EnvironmentVariables } from '../config/env.validation';
import { UsersService } from '../users/users.service';

import { Child, type ChildDocument, type ChildStatus } from './child.schema';
import { ageFromDateOfBirth } from './date-of-birth';
import type { ChildDto, ChildProfileDto, ChildSelfDto, CreateChildDto, UpdateChildDto } from './dto/child.dto';

type Id = Types.ObjectId | string;

/** Parent view, the only one with the date of birth. Built field by field (never spread a document). */
export function toChildDto(child: ChildDocument, now = Date.now()): ChildDto {
  return {
    id: child._id.toHexString(),
    displayName: child.displayName,
    dateOfBirth: child.dateOfBirth,
    age: ageFromDateOfBirth(child.dateOfBirth, now),
    avatarId: child.avatarId,
    interests: [...child.interests],
    status: child.status,
    createdAt: child.createdAt.toISOString(),
    updatedAt: child.updatedAt.toISOString(),
  };
}

type ProfileFields = Pick<Child, 'displayName' | 'avatarId' | 'dateOfBirth'> & { _id: Types.ObjectId };

export function toChildProfileDto(child: ProfileFields, now = Date.now()): ChildProfileDto {
  return {
    id: child._id.toHexString(),
    displayName: child.displayName,
    age: ageFromDateOfBirth(child.dateOfBirth, now),
    avatarId: child.avatarId,
  };
}

export function toChildSelfDto(child: ChildDocument, now = Date.now()): ChildSelfDto {
  return {
    id: child._id.toHexString(),
    displayName: child.displayName,
    age: ageFromDateOfBirth(child.dateOfBirth, now),
    avatarId: child.avatarId,
    interests: [...child.interests],
  };
}

export function childNotFound(): NotFoundException {
  return new NotFoundException({ message: 'Child profile not found', code: CHILD_ERRORS.notFound });
}

export function childInactive(): ConflictException {
  return new ConflictException({ message: 'This child profile is deactivated', code: CHILD_ERRORS.inactive });
}

/**
 * Child profiles. Every query is scoped by the owning parent: another parent's child is reported as
 * "not found" (404), never "forbidden", so ids can't be probed.
 */
@Injectable()
export class ChildrenService implements OnModuleInit {
  private readonly logger = new Logger(ChildrenService.name);
  private readonly maxChildren: number;
  /** Run after a child is deleted (artworks register here, which avoids a circular module import). */
  private readonly removalHooks: ((parentId: string, childId: string) => Promise<void>)[] = [];
  /** Run after a child is deactivated or reactivated (keeps the artworks' status copy in step). */
  private readonly statusHooks: ((childId: string, active: boolean) => Promise<void>)[] = [];

  constructor(
    @InjectModel(Child.name) private readonly children: Model<Child>,
    @InjectConnection() private readonly connection: Connection,
    private readonly users: UsersService,
    private readonly sessions: SessionsService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.maxChildren = config.get('MAX_CHILDREN_PER_PARENT', { infer: true });
  }

  onModuleInit(): void {
    this.connection
      .asPromise()
      .then(() => this.children.createIndexes())
      .catch((error: Error) => this.logger.warn(`Could not ensure child indexes: ${error.name}`));
  }

  async create(parentId: Id, input: CreateChildDto): Promise<ChildDocument> {
    if (!(await this.users.reserveChildSlot(parentId, this.maxChildren))) {
      throw new ConflictException({
        message: `A parent can have at most ${this.maxChildren} child profiles`,
        code: CHILD_ERRORS.limitReached,
      });
    }
    try {
      const created = await this.children.create({
        parentId: new Types.ObjectId(String(parentId)),
        displayName: input.displayName,
        dateOfBirth: input.dateOfBirth,
        avatarId: input.avatarId,
        interests: input.interests ?? [],
        status: 'active',
      });
      return created;
    } catch (error) {
      await this.users.releaseChildSlot(parentId);
      throw error;
    }
  }

  listForParent(parentId: Id): Promise<ChildDocument[]> {
    return this.children.find({ parentId }).select('+dateOfBirth').sort({ createdAt: 1, _id: 1 }).exec();
  }

  /** Active children for the profile picker (the DOB is read only to compute the age). */
  activeProfiles(parentId: Id): Promise<ProfileFields[]> {
    return this.children
      .find({ parentId, status: 'active' })
      .select('displayName avatarId +dateOfBirth')
      .sort({ createdAt: 1, _id: 1 })
      .lean<ProfileFields[]>()
      .exec();
  }

  async getForParent(parentId: Id, childId: string): Promise<ChildDocument> {
    if (!Types.ObjectId.isValid(childId)) throw childNotFound();
    const child = await this.children.findOne({ _id: childId, parentId }).select('+dateOfBirth').exec();
    if (!child) throw childNotFound();
    return child;
  }

  /** An active child of this parent (with the date of birth, for computing the age), or an error. */
  async getActiveForParent(parentId: Id, childId: string): Promise<ChildDocument> {
    const child = await this.getForParent(parentId, childId);
    if (child.status !== 'active') throw childInactive();
    return child;
  }

  /** Used by the access guard on every child request: the child still exists, is active and is theirs. */
  async isActiveChildOf(childId: string, parentId: string): Promise<boolean> {
    return (await this.children.exists({ _id: childId, parentId, status: 'active' }).exec()) !== null;
  }

  async update(parentId: Id, childId: string, patch: UpdateChildDto): Promise<ChildDocument> {
    if (!Types.ObjectId.isValid(childId)) throw childNotFound();
    const $set: Partial<Child> = {};
    if (patch.displayName !== undefined) $set.displayName = patch.displayName;
    if (patch.dateOfBirth !== undefined) $set.dateOfBirth = patch.dateOfBirth;
    if (patch.avatarId !== undefined) $set.avatarId = patch.avatarId;
    if (patch.interests !== undefined) $set.interests = patch.interests;
    const child = await this.children
      .findOneAndUpdate({ _id: childId, parentId }, { $set }, { returnDocument: 'after', runValidators: true })
      .select('+dateOfBirth')
      .exec();
    if (!child) throw childNotFound();
    return child;
  }

  /**
   * Deactivating ends every child session of this child. The status is written first: the access guard
   * and child refresh check it, so a session started concurrently can't outlive the deactivation.
   */
  async setStatus(parentId: Id, childId: string, status: ChildStatus): Promise<ChildDocument> {
    if (!Types.ObjectId.isValid(childId)) throw childNotFound();
    const child = await this.children
      .findOneAndUpdate({ _id: childId, parentId }, { $set: { status } }, { returnDocument: 'after' })
      .select('+dateOfBirth')
      .exec();
    if (!child) throw childNotFound();
    if (status === 'inactive') await this.sessions.revokeForChild(child._id, 'child_deactivated');
    for (const hook of this.statusHooks) {
      // A failure only delays the denormalized copy: shared artwork reads check the child itself.
      await hook(child._id.toHexString(), status === 'active').catch((error: Error) =>
        this.logger.error(`Child status hook failed: ${error.name}`),
      );
    }
    return child;
  }

  onChildStatusChanged(hook: (childId: string, active: boolean) => Promise<void>): void {
    this.statusHooks.push(hook);
  }

  /**
   * Nickname, avatar and status of children, for showing published artworks. Never the date of birth.
   * Children missing from the result don't exist any more.
   */
  async publicProfiles(
    ids: (Types.ObjectId | string)[],
  ): Promise<Map<string, { displayName: string; avatarId: string; active: boolean }>> {
    if (ids.length === 0) return new Map();
    const rows = await this.children
      .find({ _id: { $in: ids } }, { displayName: 1, avatarId: 1, status: 1 })
      .lean<{ _id: Types.ObjectId; displayName: string; avatarId: string; status: ChildStatus }[]>()
      .exec();
    return new Map(
      rows.map((c) => [
        c._id.toHexString(),
        { displayName: c.displayName, avatarId: c.avatarId, active: c.status === 'active' },
      ]),
    );
  }

  /** Is this child (of any parent) active right now? Read from the child record itself. */
  async isActive(childId: Types.ObjectId | string): Promise<boolean> {
    return (await this.children.exists({ _id: childId, status: 'active' }).exec()) !== null;
  }

  async inactiveChildIds(): Promise<Types.ObjectId[]> {
    const rows = await this.children
      .find({ status: { $ne: 'active' } }, { _id: 1 })
      .lean()
      .exec();
    return rows.map((c) => c._id);
  }

  /**
   * Takes one publication request from the child's hourly allowance, atomically (a fixed one-hour
   * window): concurrent requests can't pass the limit. False when the allowance is used up.
   */
  async consumePublicationRequest(childId: string, max: number, now = new Date()): Promise<boolean> {
    const cutoff = new Date(now.getTime() - 60 * 60 * 1000);
    const expired = { $lte: [{ $ifNull: ['$publicationWindowAt', null] }, cutoff] };
    const result = await this.children
      .updateOne(
        {
          _id: childId,
          $or: [
            { publicationWindowAt: null },
            { publicationWindowAt: { $lte: cutoff } },
            { publicationWindowCount: { $lt: max } },
          ],
        },
        [
          {
            $set: {
              publicationWindowAt: { $cond: [expired, now, '$publicationWindowAt'] },
              publicationWindowCount: {
                $cond: [expired, 1, { $add: [{ $ifNull: ['$publicationWindowCount', 0] }, 1] }],
              },
            },
          },
        ],
        { updatePipeline: true },
      )
      .exec();
    return result.modifiedCount === 1;
  }

  /** Gives a request back when it changed nothing (e.g. the artwork was in the wrong state). */
  async refundPublicationRequest(childId: string): Promise<void> {
    await this.children
      .updateOne({ _id: childId, publicationWindowCount: { $gt: 0 } }, { $inc: { publicationWindowCount: -1 } })
      .exec();
  }

  /**
   * Permanent deletion (the app asks the parent to confirm first). Ends the child's sessions, then runs
   * the removal hooks (deletes the child's artworks and their files). A hook failure is logged, not
   * returned: the child is gone either way, and leftover files are removed by the orphan sweeper.
   */
  async remove(parentId: Id, childId: string): Promise<void> {
    if (!Types.ObjectId.isValid(childId)) throw childNotFound();
    const deleted = await this.children.findOneAndDelete({ _id: childId, parentId }).exec();
    if (!deleted) throw childNotFound();
    await this.users.releaseChildSlot(parentId);
    await this.sessions.revokeForChild(deleted._id, 'child_deleted');
    for (const hook of this.removalHooks) {
      await hook(String(parentId), deleted._id.toHexString()).catch((error: Error) =>
        this.logger.error(`Child removal cleanup failed: ${error.name}`),
      );
    }
  }

  /** Every child profile of the parent (any status), for account deletion. */
  async idsForParent(parentId: Id): Promise<string[]> {
    const rows = await this.children.find({ parentId }, { _id: 1 }).lean<{ _id: Types.ObjectId }[]>().exec();
    return rows.map((row) => row._id.toHexString());
  }

  onChildRemoved(hook: (parentId: string, childId: string) => Promise<void>): void {
    this.removalHooks.push(hook);
  }

  /** True if the child exists (any status) and belongs to the parent. */
  async isChildOf(childId: string, parentId: Id): Promise<boolean> {
    if (!Types.ObjectId.isValid(childId)) return false;
    return (await this.children.exists({ _id: childId, parentId }).exec()) !== null;
  }

  /**
   * Reserves one artwork slot and its bytes on an active child, atomically: concurrent uploads can't
   * pass the per-child limit, and an upload can't land on a deactivated child.
   * Returns 'ok', 'inactive' (missing, not theirs, or deactivated) or 'limit'.
   */
  async reserveArtwork(
    parentId: Id,
    childId: string,
    bytes: number,
    max: number,
  ): Promise<'ok' | 'inactive' | 'limit'> {
    const reserved = await this.children
      .updateOne(
        {
          _id: childId,
          parentId,
          status: 'active',
          $or: [{ artworksCount: { $lt: max } }, { artworksCount: { $exists: false } }],
        },
        { $inc: { artworksCount: 1, artworkBytes: bytes } },
      )
      .exec();
    if (reserved.modifiedCount === 1) return 'ok';
    return (await this.isActiveChildOf(childId, String(parentId))) ? 'limit' : 'inactive';
  }

  async releaseArtwork(childId: string, bytes: number, count = 1): Promise<void> {
    await this.children.updateOne({ _id: childId }, { $inc: { artworksCount: -count, artworkBytes: -bytes } }).exec();
  }

  /** Sets the counters to the true values (used by the reconcile tool). */
  async setArtworkUsage(childId: Types.ObjectId, count: number, bytes: number): Promise<void> {
    await this.children.updateOne({ _id: childId }, { $set: { artworksCount: count, artworkBytes: bytes } }).exec();
  }

  /** Artwork counters of every child of the parent (usage per child). */
  artworkUsage(parentId: Id): Promise<{ _id: Types.ObjectId; artworksCount?: number; artworkBytes?: number }[]> {
    return this.children
      .find({ parentId }, { _id: 1, artworksCount: 1, artworkBytes: 1 })
      .sort({ createdAt: 1, _id: 1 })
      .lean<{ _id: Types.ObjectId; artworksCount?: number; artworkBytes?: number }[]>()
      .exec();
  }

  /** Every child id (reconciliation). */
  async allChildIds(): Promise<{ _id: Types.ObjectId; parentId: Types.ObjectId }[]> {
    return this.children
      .find({}, { _id: 1, parentId: 1 })
      .lean<{ _id: Types.ObjectId; parentId: Types.ObjectId }[]>()
      .exec();
  }
}
