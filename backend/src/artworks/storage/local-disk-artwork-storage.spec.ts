import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, utimesSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { Types } from 'mongoose';

import {
  artworkKey,
  InvalidStorageKeyError,
  parseArtworkKey,
  storagePrefix,
  StoredFileNotFoundError,
  StorageUnavailableError,
} from './artwork-storage';
import { LocalDiskArtworkStorage, storagePathProblem } from './local-disk-artwork-storage';

const id = () => new Types.ObjectId().toHexString();

async function read(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString();
}

/** Windows needs admin rights for symlinks but not for junctions, which Node also reports as links. */
const LINK_TYPE = process.platform === 'win32' ? 'junction' : 'dir';

describe('artwork storage keys', () => {
  it('builds {parentId}/{childId}/{artworkId}/{image|thumbnail}.webp from ObjectIds only', () => {
    const location = { parentId: id(), childId: id(), artworkId: id() };
    const key = artworkKey(location, 'image');
    expect(key).toBe(`${location.parentId}/${location.childId}/${location.artworkId}/image.webp`);
    expect(parseArtworkKey(artworkKey(location, 'thumbnail'))).toEqual({ ...location, variant: 'thumbnail' });
    expect(storagePrefix(location.parentId)).toBe(`${location.parentId}/`);
    expect(storagePrefix(location.parentId, location.childId)).toBe(`${location.parentId}/${location.childId}/`);
  });

  it('refuses anything that is not a generated key (names, traversal, absolute paths)', () => {
    const [p, c, a] = [id(), id(), id()];
    for (const bad of [
      `${p}/${c}/${a}/original.jpg`,
      `${p}/${c}/../${a}/image.webp`,
      `../../etc/passwd`,
      `/etc/passwd`,
      `${p}\\${c}\\${a}\\image.webp`,
      `salma/${c}/${a}/image.webp`,
      `${p}/${c}/${a}/image.webp/../../x`,
    ]) {
      expect(() => parseArtworkKey(bad)).toThrow(InvalidStorageKeyError);
    }
    expect(() => artworkKey({ parentId: '../x', childId: c, artworkId: a }, 'image')).toThrow(InvalidStorageKeyError);
    expect(() => storagePrefix('parent@example.com')).toThrow(InvalidStorageKeyError);
  });
});

describe('LocalDiskArtworkStorage', () => {
  let root: string;
  let storage: LocalDiskArtworkStorage;
  const owner = { parentId: id(), childId: id() };

  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), 'artwork-storage-'));
    storage = new LocalDiskArtworkStorage(root);
    expect(await storage.init()).toBe(true);
  });

  it('writes atomically into the {parent}/{child}/{artwork} folders and reads back', async () => {
    const location = { ...owner, artworkId: id() };
    const key = artworkKey(location, 'image');
    await storage.put(key, Buffer.from('pixels'));
    expect(readFileSync(path.join(root, owner.parentId, owner.childId, location.artworkId, 'image.webp'), 'utf8')).toBe(
      'pixels',
    );
    const file = await storage.open(key);
    expect(file.bytes).toBe(6);
    expect(await read(file.stream)).toBe('pixels');
    // No temp file left behind.
    expect(await storage.cleanTemp(new Date(Date.now() + 1000))).toBe(0);
  });

  it('reports missing files as not found', async () => {
    await expect(storage.open(artworkKey({ ...owner, artworkId: id() }, 'image'))).rejects.toBeInstanceOf(
      StoredFileNotFoundError,
    );
    await expect(storage.open('../../etc/passwd')).rejects.toBeInstanceOf(StoredFileNotFoundError);
  });

  it('deletes one artwork, one child or a whole account by prefix, idempotently', async () => {
    const [a1, a2] = [id(), id()];
    const otherChild = id();
    await storage.put(artworkKey({ ...owner, artworkId: a1 }, 'image'), Buffer.from('1'));
    await storage.put(artworkKey({ ...owner, artworkId: a2 }, 'image'), Buffer.from('22'));
    await storage.put(artworkKey({ ...owner, childId: otherChild, artworkId: id() }, 'thumbnail'), Buffer.from('333'));

    expect(await storage.usage(storagePrefix(owner.parentId))).toBe(6);
    expect(await storage.usage(storagePrefix(owner.parentId, owner.childId))).toBe(3);

    await storage.deletePrefix(storagePrefix(owner.parentId, owner.childId, a1));
    await storage.deletePrefix(storagePrefix(owner.parentId, owner.childId, a1)); // again: no error
    expect(await storage.usage(storagePrefix(owner.parentId, owner.childId))).toBe(2);

    await storage.deletePrefix(storagePrefix(owner.parentId, owner.childId));
    expect(existsSync(path.join(root, owner.parentId, owner.childId))).toBe(false);
    expect(await storage.usage(storagePrefix(owner.parentId, otherChild))).toBe(3);

    await storage.deletePrefix(storagePrefix(owner.parentId));
    expect(existsSync(path.join(root, owner.parentId))).toBe(false);
    await expect(storage.deletePrefix('../')).rejects.toBeInstanceOf(InvalidStorageKeyError);
  });

  it('lists stored artworks for the sweeper and cleans old temp files only', async () => {
    const artworkId = id();
    await storage.put(artworkKey({ ...owner, artworkId }, 'image'), Buffer.from('x'));
    mkdirSync(path.join(root, 'not-an-id'));
    const listed = [];
    for await (const item of storage.listArtworks()) listed.push(item);
    expect(listed).toEqual([expect.objectContaining({ ...owner, artworkId })]);

    const old = path.join(root, '.tmp', 'crashed.part');
    const fresh = path.join(root, '.tmp', 'uploading.part');
    writeFileSync(old, 'x');
    writeFileSync(fresh, 'y');
    const twoHoursAgo = new Date(Date.now() - 2 * 3600_000);
    utimesSync(old, twoHoursAgo, twoHoursAgo);
    expect(await storage.cleanTemp(new Date(Date.now() - 3600_000))).toBe(1);
    expect(existsSync(fresh)).toBe(true);
  });

  it('is unavailable (not crashing) when the folder cannot be used', async () => {
    const file = path.join(root, 'a-file');
    writeFileSync(file, 'x');
    const broken = new LocalDiskArtworkStorage(path.join(file, 'below-a-file'));
    expect(await broken.init()).toBe(false);
    await expect(
      broken.put(artworkKey({ ...owner, artworkId: id() }, 'image'), Buffer.from('x')),
    ).rejects.toBeInstanceOf(StorageUnavailableError);
  });

  it('never follows a symbolic link planted inside the storage', async () => {
    const outside = mkdtempSync(path.join(tmpdir(), 'outside-'));
    writeFileSync(path.join(outside, 'secret.txt'), 'secret');
    // The account folder is a link to a folder outside the storage.
    const linkedParent = id();
    symlinkSync(outside, path.join(root, linkedParent), LINK_TYPE);
    const location = { parentId: linkedParent, childId: id(), artworkId: id() };

    await expect(storage.put(artworkKey(location, 'image'), Buffer.from('x'))).rejects.toThrow();
    await expect(storage.open(artworkKey(location, 'image'))).rejects.toBeInstanceOf(StoredFileNotFoundError);
    await storage.deletePrefix(storagePrefix(linkedParent, location.childId)).catch(() => undefined);
    expect(readFileSync(path.join(outside, 'secret.txt'), 'utf8')).toBe('secret');
    // Deleting the account prefix removes the link itself, never the target's content.
    await storage.deletePrefix(storagePrefix(linkedParent));
    expect(readFileSync(path.join(outside, 'secret.txt'), 'utf8')).toBe('secret');
    expect(await storage.usage(storagePrefix(linkedParent))).toBe(0);
  });

  it('never follows a link at the child or artwork level either', async () => {
    const outside = mkdtempSync(path.join(tmpdir(), 'outside-'));
    writeFileSync(path.join(outside, 'image.webp'), 'not yours');
    const location = { ...owner, artworkId: id() };
    mkdirSync(path.join(root, owner.parentId, owner.childId), { recursive: true });
    symlinkSync(outside, path.join(root, owner.parentId, owner.childId, location.artworkId), LINK_TYPE);

    await expect(storage.open(artworkKey(location, 'image'))).rejects.toBeInstanceOf(StoredFileNotFoundError);
    await expect(storage.put(artworkKey(location, 'image'), Buffer.from('x'))).rejects.toThrow();
    const listed = [];
    for await (const item of storage.listArtworks()) listed.push(item);
    expect(listed).toEqual([]);
    await storage.deletePrefix(storagePrefix(owner.parentId, owner.childId, location.artworkId));
    expect(readFileSync(path.join(outside, 'image.webp'), 'utf8')).toBe('not yours');
  });
});

describe('storagePathProblem', () => {
  it('refuses a storage folder inside the app folder or public_html', () => {
    const app = path.resolve('/home/user/creativity-api');
    expect(storagePathProblem(path.join(app, 'uploads'), app)).toMatch(/outside the application/);
    expect(storagePathProblem(app, app)).toMatch(/outside the application/);
    expect(storagePathProblem(path.resolve('/home/user/public_html/art'), app)).toMatch(/public_html/);
    expect(storagePathProblem(path.resolve('/home/user/creativity-data/artworks'), app)).toBeNull();
  });
});
