import { TestBed } from '@angular/core/testing';
import { firstValueFrom, last } from 'rxjs';

import { ChildrenStore } from '../state/children.store';
import { MyArtworksStore } from '../state/my-artworks.store';
import { SessionStore } from '../state/session.store';
import { MockArtworkRepository } from '../testing/mock-artwork.repository';
import { TEST_CONSENT } from '../testing/test-consent';

import { ArtworkImageCache } from './artwork-image-cache';

const own = (id: string) => ({ id, source: 'own' as const });

describe('ArtworkImageCache', () => {
  let created: number;
  let revoked: string[];

  beforeEach(() => {
    localStorage.clear();
    created = 0;
    revoked = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:test/${++created}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => void revoked.push(url));
  });
  afterEach(() => vi.restoreAllMocks());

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
    const done = await firstValueFrom(
      TestBed.inject(MyArtworksStore)
        .upload({
          title: 'صاروخ',
          description: '',
          category: 'drawing',
          clientUploadId: crypto.randomUUID(),
          image: new Blob(['x'], { type: 'image/png' }),
        })
        .pipe(last()),
    );
    const id = done.type === 'done' ? done.artwork.id : '';
    return {
      cache: TestBed.inject(ArtworkImageCache),
      repo: TestBed.inject(MockArtworkRepository),
      children,
      second,
      id,
    };
  }

  it('fetches each image once with the current audience', async () => {
    const { cache, repo, id } = await setup();
    const url = await cache.url(own(id), 'thumbnail');
    expect(await cache.url(own(id), 'thumbnail')).toBe(url);
    expect(url.startsWith('blob:')).toBe(true);
    expect(repo.imageRequests).toEqual([`child:thumbnail:${id}`]);
  });

  it('revokes every object URL when the child changes', async () => {
    const { cache, children, second, id } = await setup();
    const url = await cache.url(own(id), 'thumbnail');
    await children.select(second.id);
    TestBed.tick();
    expect(revoked).toContain(url);
    expect(cache.size).toBe(0);
    // The sibling can't load it.
    await expect(cache.url(own(id), 'thumbnail')).rejects.toMatchObject({ code: 'not-found' });
  });

  it('throws away an image that arrives after the session changed', async () => {
    const { cache, repo, children, second, id } = await setup();
    let release!: (blob: Blob) => void;
    vi.spyOn(repo, 'fetchImage').mockReturnValueOnce(new Promise<Blob>((resolve) => (release = resolve)));
    const pending = cache.url(own(id), 'image');
    await children.select(second.id);
    TestBed.tick();
    release(new Blob(['late']));
    await expect(pending).rejects.toMatchObject({ code: 'session-expired' });
    expect(created).toBe(0);
    expect(cache.size).toBe(0);
  });

  it('releases both images after a deletion', async () => {
    const { cache, id } = await setup();
    const thumb = await cache.url(own(id), 'thumbnail');
    const full = await cache.url(own(id), 'image');
    cache.forget(id);
    expect(revoked).toEqual(expect.arrayContaining([thumb, full]));
    expect(cache.size).toBe(0);
  });

  it('loads shared artworks through Explore and refuses images of the wrong session', async () => {
    const { cache, repo, id } = await setup();
    const shared = repo.seedPublished({ title: 'بحر' });
    await cache.url({ id: shared, source: 'explore' }, 'thumbnail');
    expect(repo.imageRequests).toContain(`explore:thumbnail:${shared}`);
    // A parent-view image needs a parent session.
    await expect(cache.url({ id, source: 'family' }, 'thumbnail')).rejects.toMatchObject({ code: 'session-expired' });
  });

  it('forgets an Explore image that is no longer shared, and a later request gets not-found', async () => {
    const { cache, repo } = await setup();
    const shared = repo.seedPublished({ title: 'بحر' });
    const url = await cache.url({ id: shared, source: 'explore' }, 'thumbnail');
    repo.setState(shared, 'unpublished');
    cache.forget(shared);
    expect(revoked).toContain(url);
    await expect(cache.url({ id: shared, source: 'explore' }, 'thumbnail')).rejects.toMatchObject({
      code: 'not-found',
    });
    expect(cache.size).toBe(0);
  });
});
