import { HttpEventType, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { API_BASE_URL } from '../api/api-config';
import type { ArtworkUploadEvent } from '../repositories/artwork.repository';

import type { ApiArtwork } from './artwork-api.types';
import { RestArtworkRepository } from './rest-artwork.repository';

const API = 'https://api.test/v1';

const artwork: ApiArtwork = {
  id: 'a1',
  childId: 'c1',
  title: 'صاروخ',
  description: '',
  category: 'drawing',
  image: { width: 800, height: 600, bytes: 1000, mimeType: 'image/webp' },
  thumbnail: { width: 480, height: 360, bytes: 100, mimeType: 'image/webp' },
  publication: {
    state: 'private',
    revision: 0,
    contentVersion: 1,
    requestedAt: null,
    decidedAt: null,
    publishedAt: null,
    unpublishedAt: null,
    rejectionReason: null,
    unpublishedBy: null,
    blocked: false,
  },
  reactions: { counts: {}, total: 0 },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('RestArtworkRepository', () => {
  let repo: RestArtworkRepository;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
        RestArtworkRepository,
      ],
    });
    repo = TestBed.inject(RestArtworkRepository);
    backend = TestBed.inject(HttpTestingController);
  });
  afterEach(() => backend.verify());

  const upload = () =>
    repo.upload({
      title: ' صاروخ ',
      description: '',
      category: 'drawing',
      clientUploadId: '3f1c7c3e-0000-4000-8000-000000000001',
      image: new Blob(['x'], { type: 'image/png' }),
    });

  it('sends multipart without any owner id and reports progress', () => {
    const events: ArtworkUploadEvent[] = [];
    upload().subscribe((e) => events.push(e));
    const req = backend.expectOne(`${API}/child-session/artworks`);
    expect(req.request.method).toBe('POST');
    const body = req.request.body as FormData;
    expect(body.get('title')).toBe('صاروخ');
    expect(body.get('description')).toBeNull();
    expect(body.get('clientUploadId')).toBe('3f1c7c3e-0000-4000-8000-000000000001');
    expect(body.get('image')).toBeInstanceOf(Blob);
    expect(body.has('childId') || body.has('parentId')).toBe(false);
    expect(req.request.reportProgress).toBe(true);

    req.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    req.flush(artwork, { status: 201, statusText: 'Created' });
    expect(events).toEqual([
      { type: 'progress', loaded: 50, total: 100 },
      { type: 'done', artwork },
    ]);
  });

  it('cancels the request when unsubscribed', () => {
    const subscription = upload().subscribe();
    const req = backend.expectOne(`${API}/child-session/artworks`);
    subscription.unsubscribe();
    expect(req.cancelled).toBe(true);
  });

  it.each([
    [409, { code: 'quota_exceeded', scope: 'child' }, 'quota-child'],
    [409, { code: 'quota_exceeded', scope: 'parent' }, 'quota-parent'],
    [409, { code: 'quota_exceeded', scope: 'storage' }, 'quota-storage'],
    [413, { code: 'payload_too_large' }, 'too-large'],
    [415, { code: 'unsupported_image_type' }, 'unsupported-type'],
    [422, { code: 'corrupt_image' }, 'corrupt'],
    [422, { code: 'image_dimensions' }, 'dimensions'],
    [503, { code: 'server_busy' }, 'busy'],
    [503, { code: 'storage_unavailable' }, 'unavailable'],
    [401, { code: 'parent_locked' }, 'parent-locked'],
  ])('maps %s %o to %s', async (status, body, code) => {
    const result = new Promise((resolve) => upload().subscribe({ error: resolve }));
    backend.expectOne(`${API}/child-session/artworks`).flush(body, { status, statusText: 'Error' });
    expect(await result).toMatchObject({ code });
  });

  it('maps a dropped connection to network', async () => {
    const result = new Promise((resolve) => upload().subscribe({ error: resolve }));
    backend.expectOne(`${API}/child-session/artworks`).error(new ProgressEvent('error'));
    expect(await result).toMatchObject({ code: 'network' });
  });

  it('fetches images as blobs from the audience route and reads Blob error bodies', async () => {
    const ok = repo.fetchImage('parent', 'a1', 'thumbnail');
    const req = backend.expectOne(`${API}/artworks/a1/thumbnail`);
    expect(req.request.responseType).toBe('blob');
    expect(req.request.url).not.toContain('token');
    req.flush(new Blob(['img'], { type: 'image/webp' }));
    expect(await ok).toBeInstanceOf(Blob);

    const missing = repo.fetchImage('child', 'a2', 'image');
    backend
      .expectOne(`${API}/child-session/artworks/a2/image`)
      .flush(new Blob([JSON.stringify({ code: 'artwork_not_found' })], { type: 'application/json' }), {
        status: 404,
        statusText: 'Not Found',
      });
    await expect(missing).rejects.toMatchObject({ code: 'not-found' });
  });

  it('lists the parent view with an optional child filter and cursor', async () => {
    const page = repo.listForParent({ childId: 'c1', cursor: 'abc', limit: 30 });
    const req = backend.expectOne((r) => r.url === `${API}/artworks`);
    expect(req.request.params.get('childId')).toBe('c1');
    expect(req.request.params.get('cursor')).toBe('abc');
    expect(req.request.params.get('limit')).toBe('30');
    req.flush({ items: [artwork], nextCursor: null });
    expect((await page).items).toEqual([artwork]);
  });
});
