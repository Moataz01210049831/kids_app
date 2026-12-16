import type { Readable } from 'node:stream';

/**
 * Storage keys are relative and built from server-generated MongoDB ids only:
 *
 *   {parentId}/{childId}/{artworkId}/image.webp
 *   {parentId}/{childId}/{artworkId}/thumbnail.webp
 *
 * No name, email or client-provided path ever appears in a key. Only the relative key is stored in
 * MongoDB (never an absolute path), so the files can move to another disk or to object storage
 * (S3, R2...) by copying them under the same keys and adding an ArtworkStorage implementation.
 */
export type ArtworkFileVariant = 'image' | 'thumbnail';

export interface ArtworkOwner {
  parentId: string;
  childId: string;
}

export interface ArtworkLocation extends ArtworkOwner {
  artworkId: string;
}

const OBJECT_ID = /^[a-f0-9]{24}$/;
const KEY = /^([a-f0-9]{24})\/([a-f0-9]{24})\/([a-f0-9]{24})\/(image|thumbnail)\.webp$/;

export class InvalidStorageKeyError extends Error {
  constructor() {
    super('invalid_storage_key');
  }
}

export function artworkKey(location: ArtworkLocation, variant: ArtworkFileVariant): string {
  assertIds(location.parentId, location.childId, location.artworkId);
  return `${location.parentId}/${location.childId}/${location.artworkId}/${variant}.webp`;
}

/** A prefix that selects everything of one account, one child or one artwork (for cleanup and usage). */
export function storagePrefix(parentId: string, childId?: string, artworkId?: string): string {
  const parts = [parentId, childId, artworkId].filter((p): p is string => p !== undefined);
  if (artworkId !== undefined && childId === undefined) throw new InvalidStorageKeyError();
  assertIds(...parts);
  return `${parts.join('/')}/`;
}

/** Splits a key back into its ids, or throws if it isn't exactly a key we generate. */
export function parseArtworkKey(key: string): ArtworkLocation & { variant: ArtworkFileVariant } {
  const match = KEY.exec(key);
  if (!match) throw new InvalidStorageKeyError();
  return { parentId: match[1], childId: match[2], artworkId: match[3], variant: match[4] as ArtworkFileVariant };
}

export function isStoragePrefix(prefix: string): boolean {
  return /^[a-f0-9]{24}\/(?:[a-f0-9]{24}\/(?:[a-f0-9]{24}\/)?)?$/.test(prefix);
}

function assertIds(...ids: string[]): void {
  if (ids.length === 0 || ids.some((id) => !OBJECT_ID.test(id))) throw new InvalidStorageKeyError();
}

export interface StoredFile {
  stream: Readable;
  bytes: number;
}

/** One stored artwork, as seen by the orphan sweeper. */
export interface StoredArtwork extends ArtworkLocation {
  modifiedAt: Date;
}

export class StoredFileNotFoundError extends Error {
  constructor() {
    super('stored_file_not_found');
  }
}

export class StorageUnavailableError extends Error {
  constructor() {
    super('storage_unavailable');
  }
}

/**
 * Provider-independent artwork storage: everything is addressed by relative keys and prefixes, the same
 * model as object storage. Nothing outside the implementation knows about the filesystem.
 */
export abstract class ArtworkStorage {
  /** Prepares the storage and checks it is writable. False when it can't be used. */
  abstract init(): Promise<boolean>;
  abstract isReady(): boolean;
  /** Atomic: readers never see a partial file. */
  abstract put(key: string, data: Buffer): Promise<void>;
  abstract open(key: string): Promise<StoredFile>;
  /** Deletes every file under the prefix (one artwork, one child or one account). Idempotent. */
  abstract deletePrefix(prefix: string): Promise<void>;
  /** Every stored artwork, for the orphan sweeper. */
  abstract listArtworks(): AsyncIterable<StoredArtwork>;
  /** Bytes stored under a prefix (account or child), for reconciliation. */
  abstract usage(prefix: string): Promise<number>;
  /** Deletes temporary files older than the cutoff (left by crashed uploads). Returns how many. */
  abstract cleanTemp(olderThan: Date): Promise<number>;
}
