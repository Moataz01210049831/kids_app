import { TestBed } from '@angular/core/testing';

import { ArtworkError } from '../repositories/artwork.repository';
import { MockArtworkRepository } from '../testing/mock-artwork.repository';
import { TEST_CONSENT } from '../testing/test-consent';

import { ChildrenStore } from './children.store';
import { ExploreStore } from './explore.store';
import { SessionStore } from './session.store';

describe('ExploreStore', () => {
  beforeEach(() => localStorage.clear());

  /** A parent with two children, in child mode as the first one; two artworks of another family are shared. */
  async function setup() {
    await TestBed.inject(SessionStore).register({
      name: 'أب',
      email: 'a@b.co',
      password: 'secret123',
      ...TEST_CONSENT,
    });
    const children = TestBed.inject(ChildrenStore);
    const first = await children.add({ nickname: 'معاذ', dateOfBirth: '2018-05-01', avatarId: 'boy', interests: [] });
    const second = await children.add({
      nickname: 'ليلى',
      dateOfBirth: '2019-02-01',
      avatarId: 'girl-1',
      interests: [],
    });
    await children.select(first.id);
    TestBed.tick();
    const repo = TestBed.inject(MockArtworkRepository);
    const sea = repo.seedPublished({ title: 'بحر', total: 1, publishedAt: '2026-02-01T00:00:00.000Z' });
    const sun = repo.seedPublished({ title: 'شمس', total: 5, publishedAt: '2026-01-01T00:00:00.000Z' });
    return { store: TestBed.inject(ExploreStore), repo, children, second, sea, sun };
  }

  it('loads published artworks by the chosen sort without exposing ages', async () => {
    const { store, sea, sun } = await setup();
    await store.load('explore', { sort: 'recent' });
    expect(store.items('explore').map((a) => a.id)).toEqual([sea, sun]);
    await store.load('explore', { sort: 'popular' });
    expect(store.items('explore').map((a) => a.id)).toEqual([sun, sea]);
    expect(store.items('explore').every((a) => a.source === 'explore' && a.artist.age === undefined)).toBe(true);
  });

  it('drops an artwork that is no longer shared everywhere once details answer 404', async () => {
    const { store, repo, sea } = await setup();
    await store.load('explore', { sort: 'recent' });
    await store.load('home', { sort: 'popular' });
    repo.setState(sea, 'unpublished');
    await expect(store.details(sea)).rejects.toMatchObject({ code: 'not-found' });
    expect(store.items('explore').map((a) => a.id)).not.toContain(sea);
    expect(store.items('home').map((a) => a.id)).not.toContain(sea);
    expect(store.find(sea)).toBeUndefined();
  });

  it('never lets a slow response sent before a removal bring the artwork back', async () => {
    const { store, repo, sea } = await setup();
    const real = repo.explore.bind(repo);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(repo, 'explore').mockImplementationOnce(async (query) => {
      const page = await real(query); // the server still listed it
      await gate;
      return page;
    });
    const slow = store.load('explore', { sort: 'recent' });
    await store.hide(sea);
    release();
    await slow;
    expect(store.items('explore').map((a) => a.id)).not.toContain(sea);
  });

  it('lets a newer load bring back an artwork that is shared again', async () => {
    const { store, repo, sea } = await setup();
    repo.setState(sea, 'unpublished');
    await expect(store.details(sea)).rejects.toMatchObject({ code: 'not-found' });
    repo.setState(sea, 'published');
    await store.load('explore', { sort: 'recent' });
    expect(store.items('explore').map((a) => a.id)).toContain(sea);
  });

  it('reporting hides the artwork for this child and records the report', async () => {
    const { store, repo, sun } = await setup();
    await store.load('explore', { sort: 'recent' });
    await store.report(sun, 'scary');
    expect(store.items('explore').map((a) => a.id)).not.toContain(sun);
    expect(repo.reports).toEqual([{ artworkId: sun, reason: 'scary' }]);
    await store.load('explore', { sort: 'recent' });
    expect(store.items('explore').map((a) => a.id)).not.toContain(sun);
  });

  it('hiding an artist drops all their artworks from every feed, for this child only', async () => {
    const { store, repo, children, second, sea, sun } = await setup();
    const first = repo.seedPublished({ title: 'قمر', artist: 'x', publishedAt: '2026-03-01T00:00:00.000Z' });
    const again = repo.seedPublished({ title: 'نجمة', artist: 'x', publishedAt: '2026-03-02T00:00:00.000Z' });
    await store.load('explore', { sort: 'recent' });
    await store.load('home', { sort: 'popular' });
    await store.hideArtist(first);
    for (const key of ['explore', 'home'] as const) {
      const ids = store.items(key).map((a) => a.id);
      expect(ids).not.toContain(first);
      expect(ids).not.toContain(again);
      expect(ids).toEqual(expect.arrayContaining([sea, sun]));
    }
    await expect(store.details(again)).rejects.toMatchObject({ code: 'not-found' });
    // The sibling still sees the artist.
    await children.select(second.id);
    TestBed.tick();
    await store.load('explore', { sort: 'recent' });
    expect(store.items('explore').map((a) => a.id)).toContain(again);
  });

  it('reporting an artist records the report and hides the artist', async () => {
    const { store, repo } = await setup();
    const first = repo.seedPublished({ title: 'قمر', artist: 'y' });
    const again = repo.seedPublished({ title: 'نجمة', artist: 'y' });
    await store.load('explore', { sort: 'recent' });
    await store.reportArtist(first, 'inappropriate');
    expect(repo.artistReports).toEqual([{ artworkId: first, reason: 'inappropriate' }]);
    expect(store.items('explore').map((a) => a.id)).not.toContain(again);
  });

  it('updates the counts after a reaction and refuses reactions to a removed artwork', async () => {
    const { store, repo, sea } = await setup();
    await store.load('explore', { sort: 'recent' });
    const counts = await store.toggleReaction(sea, 'love', true);
    expect(counts.mine).toEqual(['love']);
    expect(store.find(sea)?.reactions.total).toBe(2);
    await store.toggleReaction(sea, 'love', false);
    expect(store.find(sea)?.reactions.total).toBe(1);
    repo.setState(sea, 'unpublished');
    await expect(store.toggleReaction(sea, 'love', true)).rejects.toBeInstanceOf(ArtworkError);
    expect(store.find(sea)).toBeUndefined();
  });

  it('starts empty for a sibling and ignores answers that arrive after the switch', async () => {
    const { store, repo, children, second } = await setup();
    await store.load('explore', { sort: 'recent' });
    const real = repo.explore.bind(repo);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(repo, 'explore').mockImplementationOnce(async (query) => {
      const page = await real(query);
      await gate;
      return page;
    });
    const slow = store.load('home', { sort: 'popular' });
    await children.select(second.id);
    TestBed.tick();
    release();
    await slow;
    expect(store.loaded('explore')).toBe(false);
    expect(store.items('home')).toEqual([]);
  });
});
