import { TestBed } from '@angular/core/testing';
import { firstValueFrom, last } from 'rxjs';

import { ArtworkError } from '../repositories/artwork.repository';
import { ChildrenStore } from '../state/children.store';
import { MyArtworksStore } from '../state/my-artworks.store';
import { SessionStore } from '../state/session.store';
import { MockArtworkRepository } from '../testing/mock-artwork.repository';
import { MockAuthRepository } from '../testing/mock-auth.repository';
import { TEST_CONSENT } from '../testing/test-consent';

import { ParentReviewService } from './parent-review.service';

const PASSWORD = 'secret123';

describe('ParentReviewService', () => {
  beforeEach(() => localStorage.clear());

  /** A parent whose child uploaded two artworks (and asked to share `request` of them), back in the parent area. */
  async function setup(request = 0) {
    const session = TestBed.inject(SessionStore);
    const auth = TestBed.inject(MockAuthRepository);
    await session.register({ name: 'أب', email: 'a@b.co', password: PASSWORD, ...TEST_CONSENT });
    const children = TestBed.inject(ChildrenStore);
    const child = await children.add({
      nickname: 'ليان',
      dateOfBirth: '2018-05-01',
      avatarId: 'girl-2',
      interests: [],
    });
    await children.select(child.id);
    TestBed.tick();
    const mine = TestBed.inject(MyArtworksStore);
    for (const title of ['شمس', 'قمر']) {
      await firstValueFrom(
        mine
          .upload({
            title,
            description: '',
            category: 'drawing',
            clientUploadId: crypto.randomUUID(),
            image: new Blob(['x'], { type: 'image/png' }),
          })
          .pipe(last()),
      );
    }
    await mine.load();
    for (const art of mine.items().slice(0, request)) await mine.requestPublication(art.id);
    await auth.exitChild(PASSWORD);
    TestBed.tick();
    const service = TestBed.inject(ParentReviewService);
    await service.load('all');
    return { service, child, auth, session, repo: TestBed.inject(MockArtworkRepository) };
  }

  it("lists the children's artworks with the child's name and counts", async () => {
    const { service, child } = await setup();
    expect(service.ownArtworks().map((a) => a.title)).toEqual(['قمر', 'شمس']);
    expect(service.ownArtworks().every((a) => a.artist.name === 'ليان' && a.publication?.state === 'private')).toBe(
      true,
    );
    expect(service.childSummaries()).toEqual([
      expect.objectContaining({ child: expect.objectContaining({ id: child.id }), total: 2, pending: 0 }),
    ]);
    expect(service.stats().pending).toBe(0);
    expect(service.usage()?.usedBytes).toBe(2200);
  });

  it('deletes an artwork and updates the counts', async () => {
    const { service, repo } = await setup();
    const id = service.ownArtworks()[0].id;
    await service.remove(id);
    expect(service.ownArtworks().map((a) => a.id)).not.toContain(id);
    expect(service.childSummaries()[0].total).toBe(1);
    expect(service.usage()?.usedBytes).toBe(1100);
    expect(repo.all).toHaveLength(1);
  });

  it("never shows another account's artworks", async () => {
    const { session } = await setup();
    await session.signOut();
    await session.register({ name: 'أم', email: 'c@d.co', password: PASSWORD, ...TEST_CONSENT });
    TestBed.tick();
    const service = TestBed.inject(ParentReviewService);
    expect(service.ownArtworks()).toEqual([]);
    await service.load();
    expect(service.ownArtworks()).toEqual([]);
    expect(service.stats().pending).toBe(0);
  });

  it('shows only pending requests in the pending tab, and approval publishes at once', async () => {
    const { service } = await setup(1);
    await service.load('pending');
    expect(service.ownArtworks()).toHaveLength(1);
    expect(service.stats().pending).toBe(1);
    const art = service.ownArtworks()[0];
    const published = await service.approve(art);
    expect(published.publication?.state).toBe('published');
    // It leaves the pending tab, and the counts follow.
    expect(service.ownArtworks()).toEqual([]);
    expect(service.stats()).toMatchObject({ pending: 0, published: 1 });
  });

  it('rejects with a predefined reason and can take a published artwork down', async () => {
    const { service } = await setup(2);
    const [first, second] = service.ownArtworks();
    const rejected = await service.reject(first, 'personal_info');
    expect(rejected.publication).toMatchObject({ state: 'rejected', rejectionReason: 'personal_info' });
    const published = await service.approve(second);
    const down = await service.unpublish(published);
    expect(down.publication).toMatchObject({ state: 'unpublished', unpublishedBy: 'parent' });
  });

  it('refuses a stale decision and reloads the artwork so the parent sees what changed', async () => {
    const { service, repo } = await setup(1);
    await service.load('pending');
    const seen = service.ownArtworks()[0];
    // The child edits it after the parent opened it.
    const stored = repo.all.find((a) => a.id === seen.id)!;
    stored.title = 'معدلة';
    stored.publication.contentVersion += 1;
    stored.publication.revision += 1;
    await expect(service.approve(seen)).rejects.toMatchObject({ code: 'content-changed' });
    expect(service.ownArtworks()[0]).toMatchObject({ title: 'معدلة', publication: { state: 'pending' } });
    expect(stored.publication.state).toBe('pending');
  });

  it('reports a locked parent area instead of showing stale data', async () => {
    const { service, repo } = await setup();
    repo.failWith = new ArtworkError('parent-locked');
    await expect(service.load()).rejects.toMatchObject({ code: 'parent-locked' });
  });
});
