import { TestBed } from '@angular/core/testing';

import { ArtworkNotFoundError, ArtworkStore } from './artwork.store';
import { ChildrenStore } from './children.store';
import { SessionStore } from './session.store';

describe('ArtworkStore', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  async function withActiveChild() {
    await TestBed.inject(SessionStore).register({ name: 'أب', email: 'a@b.co', password: 'secret123' });
    const children = TestBed.inject(ChildrenStore);
    const child = await children.add({
      nickname: 'معاذ',
      dateOfBirth: '2018-05-01',
      avatarId: 'boy',
      interests: ['drawing'],
    });
    await children.select(child.id);
    return TestBed.inject(ArtworkStore);
  }

  async function submitArtwork(store: ArtworkStore) {
    const pending = store.submit({ title: ' صاروخي ', description: '', category: 'drawing', imageUrl: 'blob:x' });
    await vi.runAllTimersAsync();
    return pending;
  }

  it('keeps new artworks private until approved', async () => {
    const store = await withActiveChild();
    const art = await submitArtwork(store);

    expect(art.status).toBe('pending_review');
    expect(art.title).toBe('صاروخي');
    expect(store.published().some((a) => a.id === art.id)).toBe(false);
    expect(store.mine().map((a) => a.id)).toEqual([art.id]);

    // Parent approval alone is not enough: platform moderation must pass too.
    store.applyModeration(art.id, 'pending');
    store.applyParentDecision(art.id, 'approved');
    expect(store.find(art.id)?.status).toBe('pending_review');
    store.applyModeration(art.id, 'passed');
    expect(store.published().some((a) => a.id === art.id)).toBe(true);
  });

  it('runs mock moderation separately from the parent decision', async () => {
    const store = await withActiveChild();
    const art = await submitArtwork(store);
    await vi.runAllTimersAsync();

    expect(store.find(art.id)?.review).toEqual({ parent: 'pending', moderation: 'passed' });
    expect(store.find(art.id)?.status).toBe('pending_review');
  });

  it('hides pending artworks from other children', async () => {
    const store = await withActiveChild();
    const art = await submitArtwork(store);

    const other = await TestBed.inject(ChildrenStore).add({
      nickname: 'ليلى',
      dateOfBirth: '2021-02-01',
      avatarId: 'girl-1',
      interests: [],
    });
    await TestBed.inject(ChildrenStore).select(other.id);

    const request = store.fetchById(art.id);
    const assertion = expect(request).rejects.toBeInstanceOf(ArtworkNotFoundError);
    await vi.runAllTimersAsync();
    await assertion;
  });

  it('only allows likes and reactions on approved artworks', async () => {
    const store = await withActiveChild();
    const art = await submitArtwork(store);

    store.toggleLike(art.id);
    store.react(art.id, 'love');
    expect(store.isLiked(art.id)).toBe(false);
    expect(store.reactionsFor(art.id)).toHaveLength(0);

    const likes = store.find('cute-cat')!.likes;
    store.toggleLike('cute-cat');
    expect(store.find('cute-cat')!.likes).toBe(likes + 1);
  });

  it('lets a child send several reactions and take one back', async () => {
    const store = await withActiveChild();
    const before = store.reactionsFor('cute-cat').length;

    expect(store.react('cute-cat', 'love')).toBe(true);
    expect(store.react('cute-cat', 'star')).toBe(true);
    expect(store.reactionsFor('cute-cat')).toHaveLength(before + 2);
    expect(store.myReactions('cute-cat')).toEqual(['star', 'love']);

    expect(store.react('cute-cat', 'love')).toBe(false);
    expect(store.myReactions('cute-cat')).toEqual(['star']);
    expect(store.reactionsFor('cute-cat')).toHaveLength(before + 1);
  });
});
