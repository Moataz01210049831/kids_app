import { randomBytes } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { lstat, mkdir, open, readdir, realpath, rename, rm, unlink } from 'node:fs/promises';
import path from 'node:path';

import {
  ArtworkStorage,
  InvalidStorageKeyError,
  isStoragePrefix,
  parseArtworkKey,
  type StoredArtwork,
  type StoredFile,
  StoredFileNotFoundError,
  StorageUnavailableError,
} from './artwork-storage';

const OBJECT_ID = /^[a-f0-9]{24}$/;
/** Not a valid ObjectId, so it can never collide with an account folder. */
const TEMP_DIR = '.tmp';
/** Not available on Windows (development only); Linux refuses to open a symlink with it. */
const O_NOFOLLOW = fsConstants.O_NOFOLLOW ?? 0;

/**
 * Artwork files on the hosting's disk (ARTWORK_STORAGE_PATH), outside public_html and outside the
 * deployed app, so files are never reachable by URL and redeploys never touch them.
 *
 * Path safety:
 * - only keys and prefixes made of server-generated ObjectIds are accepted (see artwork-storage.ts);
 * - the root is resolved once with realpath, and every path is built under it and checked to stay inside;
 * - no folder or file below the root may be a symbolic link (checked with lstat on every component),
 *   and files are opened with O_NOFOLLOW, so a planted link can't redirect a read, write or delete.
 */
export class LocalDiskArtworkStorage extends ArtworkStorage {
  private root: string;
  private ready = false;

  constructor(root: string) {
    super();
    this.root = path.resolve(root);
  }

  async init(): Promise<boolean> {
    try {
      await mkdir(this.root, { recursive: true });
      this.root = await realpath(this.root);
      const temp = path.join(this.root, TEMP_DIR);
      await mkdir(temp, { recursive: true });
      if ((await lstat(temp)).isSymbolicLink()) throw new Error('temp folder is a link');
      const probe = path.join(temp, `probe-${randomBytes(6).toString('hex')}`);
      const handle = await open(probe, fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY | O_NOFOLLOW);
      await handle.close();
      await unlink(probe);
      this.ready = true;
    } catch {
      this.ready = false;
    }
    return this.ready;
  }

  isReady(): boolean {
    return this.ready;
  }

  async put(key: string, data: Buffer): Promise<void> {
    this.assertReady();
    const { parentId, childId, artworkId } = parseArtworkKey(key);
    const target = this.inside(key.split('/'));
    // Create {parent}/{child}/{artwork} one level at a time, refusing any existing link.
    let dir = this.root;
    for (const part of [parentId, childId, artworkId]) {
      dir = path.join(dir, part);
      await mkdir(dir).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error;
      });
      await this.assertRealDirectory(dir);
    }
    const temp = path.join(this.root, TEMP_DIR, `${randomBytes(12).toString('hex')}.part`);
    try {
      const handle = await open(
        temp,
        fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY | O_NOFOLLOW,
        0o600,
      );
      try {
        await handle.writeFile(data);
        await handle.sync();
      } finally {
        await handle.close();
      }
      // rename replaces a directory entry; it never follows a link at the target.
      await rename(temp, target);
    } catch (error) {
      await unlink(temp).catch(() => undefined);
      throw error;
    }
  }

  async open(key: string): Promise<StoredFile> {
    this.assertReady();
    try {
      parseArtworkKey(key);
      const parts = key.split('/');
      const file = this.inside(parts);
      await this.assertNoLinks(parts.slice(0, -1));
      const handle = await open(file, fsConstants.O_RDONLY | O_NOFOLLOW);
      const info = await handle.stat();
      if (!info.isFile()) {
        await handle.close();
        throw new StoredFileNotFoundError();
      }
      return { stream: handle.createReadStream(), bytes: info.size };
    } catch (error) {
      if (error instanceof StoredFileNotFoundError) throw error;
      const code = (error as NodeJS.ErrnoException).code;
      // ELOOP: O_NOFOLLOW met a link. Treat like a missing file (and never serve it).
      if (code === 'ENOENT' || code === 'ELOOP' || code === 'ENOTDIR' || error instanceof InvalidStorageKeyError) {
        throw new StoredFileNotFoundError();
      }
      throw error;
    }
  }

  async deletePrefix(prefix: string): Promise<void> {
    this.assertReady();
    if (!isStoragePrefix(prefix)) throw new InvalidStorageKeyError();
    const parts = prefix.slice(0, -1).split('/');
    const target = this.inside(parts);
    try {
      // A link anywhere above the target could send rm outside the root.
      await this.assertNoLinks(parts.slice(0, -1));
      const info = await lstat(target);
      // A planted link is removed itself, never followed.
      if (info.isSymbolicLink()) await unlink(target);
      // Retries cover short locks (e.g. an antivirus scan of a file just written on Windows).
      else await rm(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return;
      throw error;
    }
  }

  async *listArtworks(): AsyncIterable<StoredArtwork> {
    this.assertReady();
    for (const parentId of await this.subdirectories(this.root)) {
      const parentDir = path.join(this.root, parentId);
      for (const childId of await this.subdirectories(parentDir)) {
        const childDir = path.join(parentDir, childId);
        for (const artworkId of await this.subdirectories(childDir)) {
          try {
            const info = await lstat(path.join(childDir, artworkId));
            yield { parentId, childId, artworkId, modifiedAt: info.mtime };
          } catch {
            // Removed meanwhile.
          }
        }
      }
    }
  }

  async usage(prefix: string): Promise<number> {
    this.assertReady();
    if (!isStoragePrefix(prefix)) throw new InvalidStorageKeyError();
    const parts = prefix.slice(0, -1).split('/');
    try {
      await this.assertNoLinks(parts);
    } catch {
      return 0;
    }
    return this.sizeOf(this.inside(parts));
  }

  async cleanTemp(olderThan: Date): Promise<number> {
    this.assertReady();
    let removed = 0;
    const dir = path.join(this.root, TEMP_DIR);
    let entries: string[] = [];
    try {
      entries = await readdir(dir);
    } catch {
      return 0;
    }
    for (const name of entries) {
      const file = path.join(dir, name);
      try {
        if ((await lstat(file)).mtime < olderThan) {
          await rm(file, { force: true, recursive: true });
          removed++;
        }
      } catch {
        // Removed meanwhile.
      }
    }
    return removed;
  }

  // ---------- helpers ----------

  /** Joins validated parts under the root and checks the result stays inside it. */
  private inside(parts: string[]): string {
    const resolved = path.resolve(this.root, ...parts);
    if (!resolved.startsWith(this.root + path.sep)) throw new InvalidStorageKeyError();
    return resolved;
  }

  /** Every existing component (relative to the root) must be a real directory, not a link. */
  private async assertNoLinks(dirParts: string[]): Promise<void> {
    let dir = this.root;
    for (const part of dirParts) {
      dir = path.join(dir, part);
      await this.assertRealDirectory(dir);
    }
  }

  private async assertRealDirectory(dir: string): Promise<void> {
    const info = await lstat(dir);
    if (info.isSymbolicLink() || !info.isDirectory()) {
      const error = new Error('not a real directory') as NodeJS.ErrnoException;
      error.code = 'ELOOP';
      throw error;
    }
  }

  /** Real subfolders with ObjectId names (links and files are skipped). */
  private async subdirectories(dir: string): Promise<string[]> {
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      return entries.filter((e) => e.isDirectory() && OBJECT_ID.test(e.name)).map((e) => e.name);
    } catch {
      return [];
    }
  }

  private async sizeOf(dir: string): Promise<number> {
    let total = 0;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return 0;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) total += await this.sizeOf(full);
      else if (entry.isFile()) total += (await lstat(full)).size;
    }
    return total;
  }

  private assertReady(): void {
    if (!this.ready) throw new StorageUnavailableError();
  }
}

/**
 * The storage folder must not be inside the deployed app (a redeploy would delete it) or inside
 * public_html (files would be downloadable without authorization).
 */
export function storagePathProblem(storagePath: string, appDir: string): string | null {
  const dir = path.resolve(storagePath);
  const relative = path.relative(path.resolve(appDir), dir);
  if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
    return 'ARTWORK_STORAGE_PATH must be outside the application folder';
  }
  if (dir.split(path.sep).some((part) => part.toLowerCase() === 'public_html')) {
    return 'ARTWORK_STORAGE_PATH must be outside public_html';
  }
  return null;
}
