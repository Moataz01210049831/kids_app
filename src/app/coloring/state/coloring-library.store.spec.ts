import { TestBed } from '@angular/core/testing';

import { COLORING_REPOSITORY } from '../data/coloring.repository';
import { FakeColoringRepository, summary } from '../testing/coloring-fixtures';

import { ColoringLibraryStore, LIBRARY_PAGE_SIZE } from './coloring-library.store';

describe('ColoringLibraryStore', () => {
  let store: ColoringLibraryStore;
  let repo: FakeColoringRepository;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [FakeColoringRepository, { provide: COLORING_REPOSITORY, useExisting: FakeColoringRepository }],
    });
    store = TestBed.inject(ColoringLibraryStore);
    repo = TestBed.inject(FakeColoringRepository);
    repo.templates = Array.from({ length: LIBRARY_PAGE_SIZE + 6 }, (_, i) =>
      summary(`tpl-${i}`, {
        category: i % 2 ? 'vehicles' : 'animals',
        difficulty: i % 3 === 0 ? 'easy' : 'medium',
      }),
    );
  });

  it('loads page by page (infinite scroll)', async () => {
    await store.reload();
    expect(store.items()).toHaveLength(LIBRARY_PAGE_SIZE);
    expect(store.hasMore()).toBe(true);
    await store.loadMore();
    expect(store.items()).toHaveLength(LIBRARY_PAGE_SIZE + 6);
    expect(store.hasMore()).toBe(false);
  });

  it('filters by category and difficulty on the server', async () => {
    await store.setFilter({ category: 'vehicles', difficulty: null });
    expect(store.items().every((i) => i.category === 'vehicles')).toBe(true);
    await store.setFilter({ category: 'animals', difficulty: 'easy' });
    expect(store.items().every((i) => i.category === 'animals' && i.difficulty === 'easy')).toBe(true);
  });

  it('offline: shows the last list seen (also filtered from the full list)', async () => {
    await store.reload();
    repo.online = false;
    await store.reload();
    expect(store.offline()).toBe(true);
    expect(store.error()).toBeNull();
    expect(store.items()).toHaveLength(LIBRARY_PAGE_SIZE);
    expect(store.hasMore()).toBe(false);
    await store.setFilter({ category: 'vehicles', difficulty: null });
    expect(store.items().length).toBeGreaterThan(0);
    expect(store.items().every((i) => i.category === 'vehicles')).toBe(true);
  });

  it('offline with nothing seen before: an error to retry', async () => {
    repo.online = false;
    await store.reload();
    expect(store.items()).toEqual([]);
    expect(store.error()?.code).toBe('network');
  });
});
