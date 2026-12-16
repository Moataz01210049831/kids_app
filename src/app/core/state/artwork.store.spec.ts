import { TestBed } from '@angular/core/testing';

import { ArtworkNotFoundError, ArtworkStore } from './artwork.store';
import { ChildrenStore } from './children.store';
import { SessionStore } from './session.store';

/** The showcase (D3): bundled sample artworks only. Children's real artworks live in MyArtworksStore. */
describe('ArtworkStore (showcase)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  async function settle<T>(promise: Promise<T>): Promise<T> {
    await vi.runAllTimersAsync();
    return promise;
  }

  it('only shows published samples from the app assets', async () => {
    const store = TestBed.inject(ArtworkStore);
    const published = await settle(store.fetchPublished());
    expect(published.length).toBeGreaterThan(0);
    expect(published.every((a) => a.status === 'approved')).toBe(true);
    expect(published.every((a) => a.imageUrl.startsWith('assets/'))).toBe(true);
  });

  it('never imports artworks saved on the device by old builds', async () => {
    localStorage.setItem(
      'artworks.own',
      JSON.stringify([{ id: 'old-1', title: 'قديمة', imageUrl: 'data:image/png;base64,AAAA', status: 'approved' }]),
    );
    const store = TestBed.inject(ArtworkStore);
    expect(store.find('old-1')).toBeUndefined();
    const assertion = expect(store.fetchById('old-1')).rejects.toBeInstanceOf(ArtworkNotFoundError);
    await vi.runAllTimersAsync();
    await assertion;
  });

  it('rejects unknown ids', async () => {
    const store = TestBed.inject(ArtworkStore);
    const request = store.fetchById('missing');
    const assertion = expect(request).rejects.toBeInstanceOf(ArtworkNotFoundError);
    await vi.runAllTimersAsync();
    await assertion;
  });

  it('likes a sample and counts it', () => {
    const store = TestBed.inject(ArtworkStore);
    const likes = store.find('cute-cat')!.likes;
    store.toggleLike('cute-cat');
    expect(store.isLiked('cute-cat')).toBe(true);
    expect(store.find('cute-cat')!.likes).toBe(likes + 1);
    store.toggleLike('cute-cat');
    expect(store.find('cute-cat')!.likes).toBe(likes);
  });

  it('lets a child send several reactions and take one back', async () => {
    await TestBed.inject(SessionStore).register({ name: 'أب', email: 'a@b.co', password: 'secret123' });
    const children = TestBed.inject(ChildrenStore);
    const child = await children.add({ nickname: 'معاذ', dateOfBirth: '2018-05-01', avatarId: 'boy', interests: [] });
    await children.select(child.id);
    const store = TestBed.inject(ArtworkStore);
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
