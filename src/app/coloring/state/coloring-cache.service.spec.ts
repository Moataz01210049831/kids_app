import { TestBed } from '@angular/core/testing';

import { COLORING_REPOSITORY } from '../data/coloring.repository';
import { ColoringError } from '../data/coloring.types';
import type { MemoryColoringDb } from '../storage/coloring-db';
import { ColoringDbProvider } from '../storage/coloring-db.provider';
import { FakeColoringRepository, sampleModel } from '../testing/coloring-fixtures';

import { ColoringCacheService, MODEL_CACHE_LIMIT } from './coloring-cache.service';

describe('ColoringCacheService', () => {
  let cache: ColoringCacheService;
  let repo: FakeColoringRepository;
  let db: MemoryColoringDb;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [FakeColoringRepository, { provide: COLORING_REPOSITORY, useExisting: FakeColoringRepository }],
    });
    cache = TestBed.inject(ColoringCacheService);
    repo = TestBed.inject(FakeColoringRepository);
    db = (await TestBed.inject(ColoringDbProvider).db()) as MemoryColoringDb;
  });

  it('downloads once, then works offline from the device', async () => {
    await cache.model('teddy-bear', 1);
    expect(repo.modelCalls).toBe(1);
    expect(cache.offlineKeys().has('teddy-bear@1')).toBe(true);
    repo.online = false;
    expect((await cache.model('teddy-bear', 1)).slug).toBe('teddy-bear');
    expect(repo.modelCalls).toBe(1);
    await expect(cache.model('happy-car', 1)).rejects.toEqual(new ColoringError('network'));
  });

  it('validates cached models again and replaces a corrupted one', async () => {
    await db.putModel({ key: 'teddy-bear@1', model: { ...sampleModel(), regions: [] }, bytes: 10, lastUsed: 1 });
    const model = await cache.model('teddy-bear', 1);
    expect(model.regions.length).toBe(3);
    expect(repo.modelCalls).toBe(1);
  });

  it('drops least recently used templates past the limit, never those with a draft', async () => {
    await cache.model('pinned-one', 1);
    await db.putDraft({
      key: 'u|c|pinned-one@1',
      owner: 'u|c',
      uid: 'u',
      childId: 'c',
      slug: 'pinned-one',
      version: 1,
      title: 'x',
      fills: {},
      recent: [],
      filled: 0,
      regionCount: 3,
      createdAt: 0,
      updatedAt: Date.now(),
    });
    // Make it the oldest.
    await db.touchModel('pinned-one@1', 0);
    for (let i = 0; i < MODEL_CACHE_LIMIT.entries + 5; i++) await cache.model(`tpl-${i}`, 1);
    const keys = new Set((await db.modelMeta()).map((m) => m.key));
    expect(keys.size).toBeLessThanOrEqual(MODEL_CACHE_LIMIT.entries);
    expect(keys.has('pinned-one@1')).toBe(true);
    expect(keys.has('tpl-0@1')).toBe(false);
    expect(keys.has(`tpl-${MODEL_CACHE_LIMIT.entries + 4}@1`)).toBe(true);
  });

  it('still returns the model when the device is too full to cache it', async () => {
    db.failWrites = 5;
    expect((await cache.model('teddy-bear', 1)).slug).toBe('teddy-bear');
    expect(cache.offlineKeys().has('teddy-bear@1')).toBe(false);
  });
});
