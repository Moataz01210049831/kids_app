import { TestBed } from '@angular/core/testing';
import { firstValueFrom, last } from 'rxjs';

import { ArtworkError } from '../repositories/artwork.repository';
import { ChildrenStore } from '../state/children.store';
import { MyArtworksStore } from '../state/my-artworks.store';
import { SessionStore } from '../state/session.store';
import { MockArtworkRepository } from '../testing/mock-artwork.repository';
import { MockAuthRepository } from '../testing/mock-auth.repository';

import { ParentReviewService } from './parent-review.service';

const PASSWORD = 'secret123';

describe('ParentReviewService', () => {
  beforeEach(() => localStorage.clear());

  /** A parent whose child uploaded two artworks, back in the parent area. */
  async function setup() {
    const session = TestBed.inject(SessionStore);
    const auth = TestBed.inject(MockAuthRepository);
    await session.register({ name: 'أب', email: 'a@b.co', password: PASSWORD });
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
    await auth.exitChild(PASSWORD);
    TestBed.tick();
    const service = TestBed.inject(ParentReviewService);
    await service.load();
    return { service, child, auth, session, repo: TestBed.inject(MockArtworkRepository) };
  }

  it("lists the children's private artworks with the child's name and counts", async () => {
    const { service, child } = await setup();
    expect(service.ownArtworks().map((a) => a.title)).toEqual(['قمر', 'شمس']);
    expect(service.ownArtworks().every((a) => a.artist.name === 'ليان' && a.visibility === 'private')).toBe(true);
    expect(service.childSummaries()).toEqual([
      expect.objectContaining({ child: expect.objectContaining({ id: child.id }), pending: 2 }),
    ]);
    expect(service.stats().pending).toBe(2);
    expect(service.usage()?.usedBytes).toBe(2200);
  });

  it('deletes an artwork and updates the counts', async () => {
    const { service, repo } = await setup();
    const id = service.ownArtworks()[0].id;
    await service.remove(id);
    expect(service.ownArtworks().map((a) => a.id)).not.toContain(id);
    expect(service.stats().pending).toBe(1);
    expect(service.usage()?.usedBytes).toBe(1100);
    expect(repo.all).toHaveLength(1);
  });

  it("never shows another account's artworks", async () => {
    const { session } = await setup();
    await session.signOut();
    await session.register({ name: 'أم', email: 'c@d.co', password: PASSWORD });
    TestBed.tick();
    const service = TestBed.inject(ParentReviewService);
    expect(service.ownArtworks()).toEqual([]);
    await service.load();
    expect(service.ownArtworks()).toEqual([]);
    expect(service.stats().pending).toBe(0);
  });

  it('reports a locked parent area instead of showing stale data', async () => {
    const { service, repo } = await setup();
    repo.failWith = new ArtworkError('parent-locked');
    await expect(service.load()).rejects.toMatchObject({ code: 'parent-locked' });
  });
});
