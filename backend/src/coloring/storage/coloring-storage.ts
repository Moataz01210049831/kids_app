import { randomBytes } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { lstat, mkdir, open, realpath, rename, rm, unlink } from 'node:fs/promises';
import path from 'node:path';

export const COLORING_FILES = ['model.json', 'preview.webp', 'source.svg'] as const;
export type ColoringFile = (typeof COLORING_FILES)[number];

const TEMPLATE_ID = /^[a-f0-9]{24}$/;
const TEMP_DIR = '.tmp';
const O_NOFOLLOW = fsConstants.O_NOFOLLOW ?? 0;

export class ColoringStorageUnavailable extends Error {}
export class ColoringFileMissing extends Error {}

/**
 * Template files on the hosting's disk (COLORING_STORAGE_PATH): {templateId}/{version}/{file}.
 * Separate from the artwork folder, so the artwork sweeper, quotas and reconcile never see them.
 * Same path rules as the artwork storage: names built from validated ids only, everything checked to
 * stay under the real root, no symbolic links followed, atomic writes (temp file + rename).
 * source.svg is kept for review and reprocessing only; no route ever serves it.
 */
export class ColoringStorage {
  private root: string;
  private ready = false;

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  async init(): Promise<boolean> {
    try {
      await mkdir(this.root, { recursive: true });
      this.root = await realpath(this.root);
      const temp = path.join(this.root, TEMP_DIR);
      await mkdir(temp, { recursive: true });
      if ((await lstat(temp)).isSymbolicLink()) throw new Error('temp folder is a link');
      this.ready = true;
    } catch {
      this.ready = false;
    }
    return this.ready;
  }

  isReady(): boolean {
    return this.ready;
  }

  async put(templateId: string, version: number, file: ColoringFile, data: Buffer): Promise<void> {
    this.assertReady();
    const [idPart, versionPart] = parts(templateId, version);
    let dir = this.root;
    for (const part of [idPart, versionPart]) {
      dir = path.join(dir, part);
      await mkdir(dir).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error;
      });
      await assertRealDirectory(dir);
    }
    const target = this.inside([idPart, versionPart, file]);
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
      await rename(temp, target);
    } catch (error) {
      await unlink(temp).catch(() => undefined);
      throw error;
    }
  }

  async read(templateId: string, version: number, file: ColoringFile): Promise<Buffer> {
    this.assertReady();
    const [idPart, versionPart] = parts(templateId, version);
    try {
      await assertRealDirectory(this.inside([idPart]));
      await assertRealDirectory(this.inside([idPart, versionPart]));
      const handle = await open(this.inside([idPart, versionPart, file]), fsConstants.O_RDONLY | O_NOFOLLOW);
      try {
        if (!(await handle.stat()).isFile()) throw new ColoringFileMissing();
        return await handle.readFile();
      } finally {
        await handle.close();
      }
    } catch (error) {
      if (error instanceof ColoringFileMissing) throw error;
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ELOOP' || code === 'ENOTDIR') throw new ColoringFileMissing();
      throw error;
    }
  }

  /** Removes one version's folder (only used to undo a version whose record could not be saved). */
  async removeVersion(templateId: string, version: number): Promise<void> {
    this.assertReady();
    const [idPart, versionPart] = parts(templateId, version);
    try {
      await assertRealDirectory(this.inside([idPart]));
      const target = this.inside([idPart, versionPart]);
      const info = await lstat(target);
      if (info.isSymbolicLink()) await unlink(target);
      else await rm(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  private inside(segments: string[]): string {
    const resolved = path.resolve(this.root, ...segments);
    if (!resolved.startsWith(this.root + path.sep)) throw new ColoringFileMissing();
    return resolved;
  }

  private assertReady(): void {
    if (!this.ready) throw new ColoringStorageUnavailable();
  }
}

function parts(templateId: string, version: number): [string, string] {
  if (!TEMPLATE_ID.test(templateId) || !Number.isInteger(version) || version < 1 || version > 999_999) {
    throw new ColoringFileMissing();
  }
  return [templateId, String(version)];
}

async function assertRealDirectory(dir: string): Promise<void> {
  const info = await lstat(dir);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    const error = new Error('not a real directory') as NodeJS.ErrnoException;
    error.code = 'ELOOP';
    throw error;
  }
}

/**
 * The coloring folder must be outside the app folder and public_html (like the artwork folder), and
 * must not overlap the artwork folder (the artwork sweeper would treat template folders as orphans).
 */
export function coloringStorageOverlap(storagePath: string, artworkPath: string): string | null {
  const dir = path.resolve(storagePath);
  const inside = (child: string, parent: string) => {
    const relative = path.relative(path.resolve(parent), path.resolve(child));
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  };
  if (inside(dir, artworkPath) || inside(artworkPath, dir)) {
    return 'COLORING_STORAGE_PATH must not be inside (or contain) ARTWORK_STORAGE_PATH';
  }
  return null;
}

export function coloringProductionPathProblem(storagePath: string, appDir: string): string | null {
  const dir = path.resolve(storagePath);
  const relative = path.relative(path.resolve(appDir), dir);
  if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
    return 'COLORING_STORAGE_PATH must be outside the application folder';
  }
  if (dir.split(path.sep).some((part) => part.toLowerCase() === 'public_html')) {
    return 'COLORING_STORAGE_PATH must be outside public_html';
  }
  return null;
}
