import { mkdtempSync, readdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  ColoringFileMissing,
  ColoringStorage,
  coloringProductionPathProblem,
  coloringStorageOverlap,
} from './coloring-storage';

const ID = 'a'.repeat(24);

describe('ColoringStorage', () => {
  let root: string;
  let storage: ColoringStorage;

  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), 'coloring-spec-'));
    storage = new ColoringStorage(root);
    expect(await storage.init()).toBe(true);
  });

  it('writes atomically under {templateId}/{version}/ and reads back', async () => {
    await storage.put(ID, 1, 'model.json', Buffer.from('{"a":1}'));
    expect((await storage.read(ID, 1, 'model.json')).toString()).toBe('{"a":1}');
    expect(readdirSync(path.join(root, ID, '1'))).toEqual(['model.json']);
    expect(readdirSync(path.join(root, '.tmp'))).toEqual([]);
  });

  it('refuses ids and versions that are not server-generated', async () => {
    await expect(storage.read('../etc', 1, 'model.json')).rejects.toBeInstanceOf(ColoringFileMissing);
    await expect(storage.read(ID, 0, 'model.json')).rejects.toBeInstanceOf(ColoringFileMissing);
    await expect(storage.put('x'.repeat(24), 1, 'model.json', Buffer.from('x'))).rejects.toBeInstanceOf(
      ColoringFileMissing,
    );
    await expect(storage.read(ID, 2, 'model.json')).rejects.toBeInstanceOf(ColoringFileMissing);
  });

  it('does not follow a planted link', async () => {
    const outside = mkdtempSync(path.join(tmpdir(), 'coloring-outside-'));
    try {
      symlinkSync(outside, path.join(root, ID), 'junction');
    } catch {
      return; // links not available here (Windows without rights)
    }
    await expect(storage.read(ID, 1, 'model.json')).rejects.toBeInstanceOf(ColoringFileMissing);
    await expect(storage.put(ID, 1, 'model.json', Buffer.from('x'))).rejects.toThrow();
    expect(readdirSync(outside)).toEqual([]);
  });

  it('removes one version folder', async () => {
    await storage.put(ID, 1, 'model.json', Buffer.from('1'));
    await storage.put(ID, 2, 'model.json', Buffer.from('2'));
    await storage.removeVersion(ID, 2);
    expect(readdirSync(path.join(root, ID))).toEqual(['1']);
  });
});

describe('coloring storage path rules', () => {
  it('must not overlap the artwork folder', () => {
    expect(coloringStorageOverlap('/data/coloring', '/data/artworks')).toBeNull();
    expect(coloringStorageOverlap('/data/artworks/coloring', '/data/artworks')).toMatch(/ARTWORK_STORAGE_PATH/);
    expect(coloringStorageOverlap('/data', '/data/artworks')).toMatch(/ARTWORK_STORAGE_PATH/);
    expect(coloringStorageOverlap('/data/artworks', '/data/artworks')).toMatch(/ARTWORK_STORAGE_PATH/);
  });

  it('production: outside the app folder and public_html', () => {
    expect(coloringProductionPathProblem('/home/u/creativity-data/coloring', '/home/u/app')).toBeNull();
    expect(coloringProductionPathProblem('/home/u/app/data', '/home/u/app')).toMatch(/application folder/);
    expect(coloringProductionPathProblem('/home/u/public_html/coloring', '/home/u/app')).toMatch(/public_html/);
  });
});
