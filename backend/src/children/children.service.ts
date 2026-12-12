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
    return child;
  }

  /** Permanent deletion (the app asks the parent to confirm first). Ends the child's sessions. */
  async remove(parentId: Id, childId: string): Promise<void> {
    if (!Types.ObjectId.isValid(childId)) throw childNotFound();
    const deleted = await this.children.findOneAndDelete({ _id: childId, parentId }).exec();
    if (!deleted) throw childNotFound();
    await this.users.releaseChildSlot(parentId);
    await this.sessions.revokeForChild(deleted._id, 'child_deleted');
  }
}
