import { TestBed } from '@angular/core/testing';

import { ChildrenStore } from './children.store';

describe('ChildrenStore', () => {
  beforeEach(() => localStorage.clear());

  it('adds a child and persists it', async () => {
    const store = TestBed.inject(ChildrenStore);
    expect(store.hasChildren()).toBe(false);

    const child = await store.add({ nickname: ' أحمد ', ageGroup: '10-12', avatarId: 'cat', interests: ['drawing'] });

    expect(child.nickname).toBe('أحمد');
    expect(child.id).toBeTruthy();
    expect(store.count()).toBe(1);
    expect(JSON.parse(localStorage.getItem('children.profiles') ?? '[]')).toHaveLength(1);
  });

  it('remembers which child is active, ignoring unknown ids', async () => {
    const store = TestBed.inject(ChildrenStore);
    const child = await store.add({ nickname: 'ليلى', ageGroup: '7-9', avatarId: 'girl-1', interests: ['stories'] });

    store.select('missing');
    expect(store.activeChild()).toBeNull();

    store.select(child.id);
    expect(store.activeChild()?.nickname).toBe('ليلى');
    expect(JSON.parse(localStorage.getItem('children.activeId') ?? 'null')).toBe(child.id);
  });
});
