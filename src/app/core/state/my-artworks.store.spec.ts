import { TestBed } from '@angular/core/testing';
import { firstValueFrom, last } from 'rxjs';

import { ArtworkError, type ArtworkUploadInput } from '../repositories/artwork.repository';
import { MockArtworkRepository } from '../testing/mock-artwork.repository';
import { MockAuthRepository } from '../testing/mock-auth.repository';
import { TEST_CONSENT } from '../testing/test-consent';

import { ChildrenStore } from './children.store';
import { MyArtworksStore } from './my-artworks.store';
import { SessionStore } from './session.store';

const PASSWORD = 'secret123';

describe('MyArtworksStore', () => {
  beforeEach(() => localStorage.clear());

  async function setup() {
    await TestBed.inject(SessionStore).register({ name: 'أب', email: 'a@b.co', password: PASSWORD, ...TEST_CONSENT });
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
    return {
      store: TestBed.inject(MyArtworksStore),
      repo: TestBed.inject(MockArtworkRepository),
      auth: TestBed.inject(MockAuthRepository),
      children,
      first,
      second,
    };
  }

  const input = (overrides: Partial<ArtworkUploadInput> = {}): ArtworkUploadInput => ({
    title: 'صاروخ',
    description: '',
    category: 'drawing',
    clientUploadId: crypto.randomUUID(),
    image: new Blob(['x'], { type: 'image/png' }),
    ...overrides,
  });

  const upload = (store: MyArtworksStore, data: ArtworkUploadInput) => firstValueFrom(store.upload(data).pipe(last()));

  it('uploads with progress and shows the artwork in the gallery', async () => {
    const { store } = await setup();
    await store.load();
    const events: string[] = [];
    await new Promise<void>((resolve, reject) =>
      store.upload(input()).subscribe({ next: (e) => events.push(e.type), complete: resolve, error: reject }),
    );
    expect(events).toEqual(['progress', 'done']);
    expect(store.items().map((a) => a.title)).toEqual(['صاروخ']);
    expect(store.items()[0].publication?.state).toBe('private');
    expect(store.items()[0].source).toBe('own');
  });

  it('stores one artwork when an upload is retried with the same id', async () => {
    const { store, repo } = await setup();
    await store.load();
    const data = input();
    const a = await upload(store, data);
    const b = await upload(store, data);
    expect(a.type === 'done' && b.type === 'done' && a.artwork.id === b.artwork.id).toBe(true);
    expect(repo.all).toHaveLength(1);
    expect(store.items()).toHaveLength(1);
  });

  it('cancels an upload when unsubscribed before it is sent', async () => {
    const { store, repo } = await setup();
    store.upload(input()).subscribe().unsubscribe();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(repo.all).toHaveLength(0);
  });

  it("keeps siblings' galleries apart", async () => {
    const { store, children, second } = await setup();
    await store.load();
    await upload(store, input({ title: 'رسمة معاذ' }));

    await children.select(second.id);
    TestBed.tick();
    expect(store.items()).toEqual([]);
    expect(store.loaded()).toBe(false);

    await store.load();
    expect(store.items()).toEqual([]);
    await expect(store.get(TestBed.inject(MockArtworkRepository).all[0].id)).rejects.toMatchObject({
      code: 'not-found',
    });
  });

  it('drops an upload result that arrives after a sibling switch', async () => {
    const { store, children, second } = await setup();
    await store.load();
    const pending = upload(store, input());
    await children.select(second.id);
    TestBed.tick();
    await store.load();
    await pending;
    expect(store.items()).toEqual([]);
  });

  it('forgets the gallery when the parent takes over', async () => {
    const { store, auth } = await setup();
    await store.load();
    await upload(store, input());
    await auth.exitChild(PASSWORD);
    TestBed.tick();
    expect(store.items()).toEqual([]);
    await expect(store.load()).rejects.toMatchObject({ code: 'session-expired' });
  });

  it('pages through the gallery', async () => {
    const { store } = await setup();
    for (let i = 0; i < 25; i++) await upload(store, input({ title: `رسمة ${i}` }));
    await store.load();
    expect(store.items()).toHaveLength(20);
    expect(store.hasMore()).toBe(true);
    await store.loadMore();
    expect(store.items()).toHaveLength(25);
    expect(store.hasMore()).toBe(false);
  });

  it('reports API failures without falling back to mock data', async () => {
    const { store, repo } = await setup();
    repo.failWith = new ArtworkError('network');
    await expect(store.load()).rejects.toMatchObject({ code: 'network' });
    expect(store.items()).toEqual([]);
    expect(store.loaded()).toBe(false);
  });

  it('never uploads artworks left on the device by old builds', async () => {
    localStorage.setItem('artworks.own', JSON.stringify([{ id: 'old', title: 'قديمة', imageUrl: 'data:,x' }]));
    const { store, repo } = await setup();
    await store.load();
    expect(repo.all).toHaveLength(0);
    expect(store.items()).toEqual([]);
  });

  it('edits and deletes an artwork', async () => {
    const { store, repo } = await setup();
    await store.load();
    const done = await upload(store, input());
    const id = done.type === 'done' ? done.artwork.id : '';
    await store.update(id, { title: 'صاروخ جديد' });
    expect(store.find(id)?.title).toBe('صاروخ جديد');
    await store.remove(id);
    expect(store.items()).toEqual([]);
    expect(repo.all).toHaveLength(0);
  });
});
