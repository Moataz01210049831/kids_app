import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, utimesSync } from 'node:fs';
import path from 'node:path';

import { getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { type Model, Types } from 'mongoose';
import sharp from 'sharp';
import request from 'supertest';

import { Artwork, ARTWORK_STORAGE_COUNTER, Counter } from '../src/artworks/artwork.schema';
import { ArtworksSweeper } from '../src/artworks/artworks-sweeper.service';
import { ArtworksService } from '../src/artworks/artworks.service';
import { ArtworkStorage, artworkKey } from '../src/artworks/storage/artwork-storage';
import { Session } from '../src/auth/schemas/session.schema';
import { Child } from '../src/children/child.schema';
import { User } from '../src/users/user.schema';

import { createTestApp, TEST_CONSENT, TEST_DB_NAME } from './create-test-app';

const BASE = '/creativity-api/v1';
const PASSWORD = 'correct horse battery';
const DOB = '2018-03-14';
const MAX_UPLOAD_MB = 1;
const MAX_PER_CHILD = 300;
const MAX_MB_PER_PARENT = 500;
const MB = 1024 * 1024;

let ipCounter = 1;
const freshIp = () => `10.4.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
let emailCounter = 1;
const freshEmail = () => `art-parent${emailCounter++}@example.com`;
const uuid = () => crypto.randomUUID();

// ---------- test images ----------

const solid = (width: number, height: number, color = '#3aa0e0') =>
  sharp({ create: { width, height, channels: 3, background: color } });

let jpegCache: Buffer | null = null;
async function smallJpeg(): Promise<Buffer> {
  jpegCache ??= await solid(800, 600).jpeg().toBuffer();
  return jpegCache;
}

/** Random pixels: compresses badly, so sizes and processing time are realistic. */
async function noisePng(width: number, height: number): Promise<Buffer> {
  const raw = randomBytes(width * height * 3);
  return sharp(raw, { raw: { width, height, channels: 3 } })
    .png({ compressionLevel: 1 })
    .toBuffer();
}

interface ParentTokens {
  accessToken: string;
  refreshToken: string;
  user: { id: string };
}
interface ChildTokens {
  accessToken: string;
  refreshToken: string;
  child: { id: string };
}
interface ArtworkBody {
  id: string;
  childId: string;
  title: string;
  description: string;
  category: string;
  image: { width: number; height: number; bytes: number; mimeType: string };
  thumbnail: { width: number; height: number; bytes: number; mimeType: string };
  publication: { state: string; revision: number; contentVersion: number; blocked: boolean };
  reactions: { counts: Record<string, number>; total: number };
}

describe('Artworks (e2e)', () => {
  let mongo: MongoMemoryServer;
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let artworks: Model<Artwork>;
  let counters: Model<Counter>;
  let children: Model<Child>;
  let users: Model<User>;
  let sessions: Model<Session>;
  let storageRoot: string;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    app = await createTestApp({
      NODE_ENV: 'test',
      MONGODB_URI: mongo.getUri(),
      API_BASE_PATH: '/creativity-api',
      CORS_ORIGINS: 'https://localhost',
      THROTTLE_LIMIT: '1000',
      ARTWORK_MAX_UPLOAD_MB: String(MAX_UPLOAD_MB),
    });
    http = request(app.getHttpServer());
    artworks = app.get(getModelToken(Artwork.name));
    counters = app.get(getModelToken(Counter.name));
    children = app.get(getModelToken(Child.name));
    users = app.get(getModelToken(User.name));
    sessions = app.get(getModelToken(Session.name));
    storageRoot = process.env.ARTWORK_STORAGE_PATH!;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  // ---------- helpers ----------

  type Method = 'get' | 'post' | 'patch' | 'delete';
  const call = (method: Method, url: string, token?: string, body?: object) => {
    let req = http[method](`${BASE}${url}`).set('X-Forwarded-For', freshIp());
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };

  interface UploadOptions {
    title?: string;
    category?: string;
    clientUploadId?: string;
    filename?: string;
    contentType?: string;
    extra?: Record<string, string>;
  }
  const upload = async (token: string, image: Buffer | null, options: UploadOptions = {}) => {
    let req = http
      .post(`${BASE}/child-session/artworks`)
      .set('X-Forwarded-For', freshIp())
      .set('Authorization', `Bearer ${token}`)
      .field('title', options.title ?? 'صاروخ في الفضاء')
      .field('category', options.category ?? 'drawing')
      .field('clientUploadId', options.clientUploadId ?? uuid());
    for (const [name, value] of Object.entries(options.extra ?? {})) req = req.field(name, value);
    if (image) {
      req = req.attach('image', image, {
        filename: options.filename ?? 'art.jpg',
        contentType: options.contentType ?? 'image/jpeg',
      });
    }
    return req;
  };

  async function register(): Promise<ParentTokens & { email: string }> {
    const email = freshEmail();
    const res = await call('post', '/auth/register', undefined, {
      name: 'ولي أمر',
      email,
      password: PASSWORD,
      ...TEST_CONSENT,
    });
    expect(res.status).toBe(201);
    return { email, ...res.body };
  }

  /** A second device of the same parent: its own session, which stays in parent mode. */
  async function login(email: string): Promise<ParentTokens> {
    const res = await call('post', '/auth/login', undefined, { email, password: PASSWORD });
    expect(res.status).toBe(200);
    return res.body;
  }

  async function createChild(token: string, name = 'سلمى'): Promise<{ id: string }> {
    const res = await call('post', '/children', token, { displayName: name, dateOfBirth: DOB, avatarId: 'girl-1' });
    expect(res.status).toBe(201);
    return res.body;
  }

  async function enter(parentToken: string, childId: string): Promise<ChildTokens> {
    const res = await call('post', `/children/${childId}/session`, parentToken);
    expect(res.status).toBe(200);
    return res.body;
  }

  /** A family: one device in child mode, a second device in parent mode. */
  async function family() {
    const first = await register();
    const child = await createChild(first.accessToken);
    const kid = await enter(first.accessToken, child.id);
    const parent = await login(first.email);
    return { email: first.email, parentId: first.user.id, oldParentToken: first.accessToken, parent, child, kid };
  }

  async function uploadOk(token: string, options: UploadOptions = {}): Promise<ArtworkBody> {
    const res = await upload(token, await smallJpeg(), options);
    expect(res.status).toBe(201);
    return res.body;
  }

  const filesOf = (parentId: string, childId: string): string[] => {
    const dir = path.join(storageRoot, parentId, childId);
    return existsSync(dir) ? readdirSync(dir) : [];
  };
  const counterOf = async () => (await counters.findById(ARTWORK_STORAGE_COUNTER).lean().exec())?.value ?? 0;
  const childCounters = (id: string) =>
    children
      .findById(id)
      .select('+artworksCount +artworkBytes')
      .lean<{ artworksCount: number; artworkBytes: number }>()
      .exec();
  const userBytes = async (id: string) =>
    (await users.findById(id).select('+artworkBytes').lean<{ artworkBytes: number }>().exec())?.artworkBytes ?? 0;

  function download(url: string, token: string) {
    return http
      .get(`${BASE}${url}`)
      .set('X-Forwarded-For', freshIp())
      .set('Authorization', `Bearer ${token}`)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });
  }

  it('uses the separate test database and a temporary storage folder', () => {
    expect(artworks.db.name).toBe(TEST_DB_NAME);
    expect(storageRoot).toContain('creativity-artworks-');
  });

  // ---------- upload ----------

  describe('upload', () => {
    it('stores a private WebP image and thumbnail under {parent}/{child}/{artwork}', async () => {
      const { parentId, child, kid } = await family();
      const res = await upload(kid.accessToken, await solid(3000, 1500).jpeg().toBuffer());
      expect(res.status).toBe(201);
      const art = res.body as ArtworkBody;
      expect(art).toMatchObject({
        childId: child.id,
        title: 'صاروخ في الفضاء',
        description: '',
        category: 'drawing',
        publication: { state: 'private', revision: 0, contentVersion: 1, blocked: false, publishedAt: null },
        reactions: { counts: {}, total: 0 },
        image: { width: 2048, height: 1024, mimeType: 'image/webp' },
        thumbnail: { width: 480, height: 240, mimeType: 'image/webp' },
      });
      // No storage key, path or URL is ever exposed.
      const text = JSON.stringify(res.body);
      expect(text).not.toMatch(/"key"|\.webp"|image\.webp|thumbnail\.webp/);
      expect(text).not.toContain(storageRoot.replace(/\\/g, '\\\\'));
      expect(text).not.toContain(parentId);

      const dir = path.join(storageRoot, parentId, child.id, art.id);
      expect(readdirSync(dir).sort()).toEqual(['image.webp', 'thumbnail.webp']);
      const stored = await artworks.findById(art.id).lean().exec();
      // Relative keys only, ownership from the session.
      expect(stored?.image.key).toBe(`${parentId}/${child.id}/${art.id}/image.webp`);
      expect(stored?.parentId.toHexString()).toBe(parentId);
      expect(path.isAbsolute(stored!.image.key)).toBe(false);
    });

    it('removes EXIF and GPS metadata from the stored files', async () => {
      const { kid } = await family();
      const withGps = await solid(600, 400)
        .jpeg()
        .withExif({
          IFD0: { Make: 'SecretPhone' },
          IFD3: {
            GPSLatitudeRef: 'N',
            GPSLatitude: '30/1 2/1 0/1',
            GPSLongitudeRef: 'E',
            GPSLongitude: '31/1 14/1 0/1',
          },
        })
        .toBuffer();
      const art = (await upload(kid.accessToken, withGps)).body as ArtworkBody;
      for (const variant of ['image', 'thumbnail']) {
        const file = await download(`/child-session/artworks/${art.id}/${variant}`, kid.accessToken);
        expect(file.status).toBe(200);
        const meta = await sharp(file.body as Buffer).metadata();
        expect(meta.format).toBe('webp');
        expect(meta.exif).toBeUndefined();
        expect((file.body as Buffer).toString('latin1')).not.toContain('SecretPhone');
      }
    });

    it('rejects invalid files by content: SVG, renamed executable, spoofed type, corrupt, oversized, huge', async () => {
      const { kid, parentId, child } = await family();
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><script/></svg>');
      const cases: [Buffer, UploadOptions, number, string][] = [
        [svg, { filename: 'art.svg', contentType: 'image/svg+xml' }, 415, 'unsupported_image_type'],
        [svg, { filename: 'art.jpg', contentType: 'image/jpeg' }, 415, 'unsupported_image_type'],
        [
          Buffer.concat([Buffer.from('MZ'), Buffer.alloc(2048)]),
          { filename: 'art.jpg' },
          415,
          'unsupported_image_type',
        ],
        [
          await solid(300, 300).png().toBuffer(),
          { filename: 'art.jpg', contentType: 'image/jpeg' },
          415,
          'image_type_mismatch',
        ],
        [
          await solid(300, 300).gif().toBuffer(),
          { filename: 'art.gif', contentType: 'image/gif' },
          415,
          'unsupported_image_type',
        ],
        [(await smallJpeg()).subarray(0, 400), {}, 422, 'corrupt_image'],
        [
          await solid(9000, 100).png().toBuffer(),
          { filename: 'a.png', contentType: 'image/png' },
          422,
          'image_dimensions',
        ],
        [
          await solid(30, 30).png().toBuffer(),
          { filename: 'a.png', contentType: 'image/png' },
          422,
          'image_dimensions',
        ],
        [await noisePng(1200, 1200), { filename: 'big.png', contentType: 'image/png' }, 413, 'payload_too_large'],
      ];
      for (const [file, options, status, code] of cases) {
        const res = await upload(kid.accessToken, file, options);
        expect({ status: res.status, code: res.body.code }).toEqual({ status, code });
      }
      // A decompression bomb: a tiny PNG whose header claims 50 000 × 50 000 pixels.
      const bomb = Buffer.from(await solid(100, 100).png().toBuffer());
      bomb.writeUInt32BE(50000, 16);
      bomb.writeUInt32BE(50000, 20);
      const res = await upload(kid.accessToken, bomb, { contentType: 'image/png' });
      expect([res.status, res.body.code]).toEqual([422, 'image_dimensions']);

      // Nothing was stored and no quota was used.
      expect(await artworks.countDocuments({ childId: child.id })).toBe(0);
      expect(filesOf(parentId, child.id)).toEqual([]);
      expect(await childCounters(child.id)).toMatchObject({ artworksCount: 0, artworkBytes: 0 });
    });

    it('validates the fields and refuses to make an artwork public', async () => {
      const { kid } = await family();
      const image = await smallJpeg();
      expect((await upload(kid.accessToken, null)).body.code).toBe('image_required');
      expect((await upload(kid.accessToken, image, { clientUploadId: 'not-a-uuid' })).status).toBe(400);
      expect((await upload(kid.accessToken, image, { category: 'weapons' })).status).toBe(400);
      expect((await upload(kid.accessToken, image, { title: '' })).status).toBe(400);
      expect((await upload(kid.accessToken, image, { title: 'x'.repeat(41) })).status).toBe(400);
      expect((await upload(kid.accessToken, image, { title: 'abc‮def' })).status).toBe(400);
      const pub = await upload(kid.accessToken, image, { extra: { visibility: 'public' } });
      expect(pub.status).toBe(400);
      const own = await upload(kid.accessToken, image, { extra: { childId: new Types.ObjectId().toHexString() } });
      expect(own.status).toBe(400);
    });

    it('returns the same artwork for a retried upload (sequential and concurrent)', async () => {
      const { kid, parentId, child } = await family();
      const clientUploadId = uuid();
      const first = await upload(kid.accessToken, await smallJpeg(), { clientUploadId });
      const retry = await upload(kid.accessToken, await smallJpeg(), { clientUploadId });
      expect([first.status, retry.status]).toEqual([201, 200]);
      expect(retry.body.id).toBe(first.body.id);

      const concurrentId = uuid();
      const results = await Promise.all(
        [1, 2, 3].map(() => upload(kid.accessToken, smallJpegSync!, { clientUploadId: concurrentId })),
      );
      expect(results.every((r) => r.status === 200 || r.status === 201)).toBe(true);
      expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
      expect(await artworks.countDocuments({ childId: child.id })).toBe(2);
      expect(filesOf(parentId, child.id)).toHaveLength(2);
      const counters = await childCounters(child.id);
      expect(counters?.artworksCount).toBe(2);
    });

    it('cleans up the files and quota when the database write fails', async () => {
      const { kid, parentId, child } = await family();
      const spy = jest.spyOn(artworks, 'create').mockRejectedValueOnce(new Error('database down') as never);
      const before = await counterOf();
      const res = await upload(kid.accessToken, await smallJpeg());
      spy.mockRestore();
      expect([res.status, res.body.code]).toEqual([503, 'storage_unavailable']);
      expect(filesOf(parentId, child.id)).toEqual([]);
      expect(await childCounters(child.id)).toMatchObject({ artworksCount: 0, artworkBytes: 0 });
      expect(await userBytes(parentId)).toBe(0);
      expect(await counterOf()).toBe(before);
    });

    it('limits concurrent image processing (queue full → 503 with Retry-After)', async () => {
      const { kid, parentId, child } = await family();
      const heavy = await solid(7900, 5000).png({ compressionLevel: 9 }).toBuffer();
      const results = await Promise.all(
        Array.from({ length: 10 }, () => upload(kid.accessToken, heavy, { contentType: 'image/png' })),
      );
      const statuses = results.map((r) => r.status);
      expect(statuses.every((s) => s === 201 || s === 503)).toBe(true);
      const busy = results.filter((r) => r.status === 503);
      expect(busy.length).toBeGreaterThan(0);
      expect(busy[0].body.code).toBe('server_busy');
      expect(busy[0].headers['retry-after']).toBeDefined();
      const created = statuses.filter((s) => s === 201).length;
      expect(await artworks.countDocuments({ childId: child.id })).toBe(created);
      expect(filesOf(parentId, child.id)).toHaveLength(created);
    }, 120_000);
  });

  // ---------- quotas ----------

  describe('quotas', () => {
    it('enforces the per-child limit even under concurrent uploads', async () => {
      const { kid, child } = await family();
      await children.updateOne({ _id: child.id }, { $set: { artworksCount: MAX_PER_CHILD - 2 } });
      const results = await Promise.all([1, 2, 3, 4, 5].map(() => upload(kid.accessToken, smallJpegSync!)));
      const statuses = results.map((r) => r.status).sort();
      expect(statuses.filter((s) => s === 201)).toHaveLength(2);
      const refused = results.filter((r) => r.status === 409);
      expect(refused).toHaveLength(3);
      expect(refused[0].body).toMatchObject({ code: 'quota_exceeded', scope: 'child' });
      expect((await childCounters(child.id))?.artworksCount).toBe(MAX_PER_CHILD);
    });

    it('enforces the account storage quota and the server storage cap', async () => {
      const { kid, parentId } = await family();
      await users.updateOne({ _id: parentId }, { $set: { artworkBytes: MAX_MB_PER_PARENT * MB - 10 } });
      const parentFull = await upload(kid.accessToken, await smallJpeg());
      expect([parentFull.status, parentFull.body.scope]).toEqual([409, 'parent']);
      expect(await userBytes(parentId)).toBe(MAX_MB_PER_PARENT * MB - 10);

      await users.updateOne({ _id: parentId }, { $set: { artworkBytes: 0 } });
      const saved = await counterOf();
      await counters.updateOne({ _id: ARTWORK_STORAGE_COUNTER }, { $set: { value: 5120 * MB - 10 } });
      const storageFull = await upload(kid.accessToken, await smallJpeg());
      expect([storageFull.status, storageFull.body.scope]).toEqual([409, 'storage']);
      expect(await userBytes(parentId)).toBe(0); // the account reservation was rolled back
      await counters.updateOne({ _id: ARTWORK_STORAGE_COUNTER }, { $set: { value: saved } });
    });

    it('reports usage per account and per child, matching the stored bytes', async () => {
      const { kid, parent, child, parentId } = await family();
      const a = await uploadOk(kid.accessToken);
      const b = await uploadOk(kid.accessToken);
      const expected = a.image.bytes + a.thumbnail.bytes + b.image.bytes + b.thumbnail.bytes;
      const usage = await call('get', '/artworks/usage', parent.accessToken).expect(200);
      expect(usage.body).toMatchObject({
        usedBytes: expected,
        limitBytes: MAX_MB_PER_PARENT * MB,
        maxArtworksPerChild: MAX_PER_CHILD,
        children: [{ childId: child.id, artworksCount: 2, bytes: expected }],
      });
      const storage = app.get(ArtworkStorage);
      expect(await storage.usage(`${parentId}/`)).toBe(expected);
    });
  });

  // ---------- reading ----------

  describe('gallery and details', () => {
    it('pages through the child gallery newest first with a stable cursor', async () => {
      const { kid } = await family();
      const created: string[] = [];
      for (let i = 0; i < 5; i++) created.push((await uploadOk(kid.accessToken, { title: `رسمة ${i}` })).id);

      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const query: string = cursor ? `?limit=2&cursor=${cursor}` : '?limit=2';
        const page = await call('get', `/child-session/artworks${query}`, kid.accessToken).expect(200);
        expect(page.body.items.length).toBeLessThanOrEqual(2);
        seen.push(...page.body.items.map((a: ArtworkBody) => a.id));
        cursor = page.body.nextCursor;
        if (cursor) await uploadOk(kid.accessToken, { title: 'جديدة أثناء التصفح' }); // must not shift pages
      } while (cursor);
      expect(seen).toEqual([...created].reverse());

      await call('get', '/child-session/artworks?cursor=@@@', kid.accessToken).expect(400);
      await call('get', '/child-session/artworks?limit=500', kid.accessToken).expect(400);
    });

    it('serves images only to their owner, with private no-store headers', async () => {
      const { kid, parent } = await family();
      const art = await uploadOk(kid.accessToken);
      const own = await download(`/child-session/artworks/${art.id}/thumbnail`, kid.accessToken);
      expect(own.status).toBe(200);
      expect(own.headers['content-type']).toBe('image/webp');
      expect(own.headers['cache-control']).toBe('private, no-store');
      expect(own.headers['x-content-type-options']).toBe('nosniff');
      expect((await sharp(own.body as Buffer).metadata()).width).toBeLessThanOrEqual(480);

      const parentView = await download(`/artworks/${art.id}/image`, parent.accessToken);
      expect(parentView.status).toBe(200);
      const details = await call('get', `/artworks/${art.id}`, parent.accessToken).expect(200);
      expect(details.body.id).toBe(art.id);
      // No token in any URL: unauthenticated image requests are refused.
      await call('get', `/child-session/artworks/${art.id}/image`).expect(401);
      await call('get', `/artworks/${art.id}/image`).expect(401);
    });

    it('never exposes the date of birth or parent details through artwork responses', async () => {
      const { kid, parent, email } = await family();
      await uploadOk(kid.accessToken);
      const bodies = [
        (await call('get', '/child-session/artworks', kid.accessToken)).text,
        (await call('get', '/artworks', parent.accessToken)).text,
      ];
      for (const text of bodies) {
        expect(text).not.toContain(DOB);
        expect(text).not.toContain(email);
        expect(text).not.toContain('dateOfBirth');
      }
    });

    it('updates title, description and category; nothing else', async () => {
      const { kid } = await family();
      const art = await uploadOk(kid.accessToken);
      const res = await call('patch', `/child-session/artworks/${art.id}`, kid.accessToken, {
        title: '  بيتي   الجميل ',
        description: 'سطر أول\nسطر ثاني',
        category: 'coloring',
      }).expect(200);
      expect(res.body).toMatchObject({ title: 'بيتي الجميل', description: 'سطر أول\nسطر ثاني', category: 'coloring' });
      await call('patch', `/child-session/artworks/${art.id}`, kid.accessToken, { visibility: 'public' }).expect(400);
      await call('patch', `/child-session/artworks/${art.id}`, kid.accessToken, {
        publication: { state: 'published' },
      }).expect(400);
      await call('patch', `/child-session/artworks/${art.id}`, kid.accessToken, { title: 'a\u0007b' }).expect(400);
    });
  });

  // ---------- authorization ----------

  describe('authorization', () => {
    it("keeps siblings out of each other's artworks", async () => {
      const first = await register();
      const salma = await createChild(first.accessToken, 'سلمى');
      const omar = await createChild(first.accessToken, 'عمر');
      const salmaKid = await enter(first.accessToken, salma.id);
      const device2 = await login(first.email);
      const omarKid = await enter(device2.accessToken, omar.id);

      const art = await uploadOk(salmaKid.accessToken);
      for (const [method, url] of [
        ['get', `/child-session/artworks/${art.id}`],
        ['get', `/child-session/artworks/${art.id}/image`],
        ['get', `/child-session/artworks/${art.id}/thumbnail`],
        ['patch', `/child-session/artworks/${art.id}`],
        ['delete', `/child-session/artworks/${art.id}`],
      ] as const) {
        const res = await call(method, url, omarKid.accessToken, method === 'patch' ? { title: 'x' } : undefined);
        expect([url, res.status, res.body.code]).toEqual([url, 404, 'artwork_not_found']);
      }
      const list = await call('get', '/child-session/artworks', omarKid.accessToken).expect(200);
      expect(list.body.items).toEqual([]);
      expect(await artworks.exists({ _id: art.id })).not.toBeNull();
    });

    it('keeps other families out (IDOR), for children and parents alike', async () => {
      const a = await family();
      const b = await family();
      const art = await uploadOk(a.kid.accessToken);
      for (const [token, prefix] of [
        [b.kid.accessToken, '/child-session/artworks'],
        [b.parent.accessToken, '/artworks'],
      ] as const) {
        for (const url of [`${prefix}/${art.id}`, `${prefix}/${art.id}/image`, `${prefix}/${art.id}/thumbnail`]) {
          const res = await call('get', url, token);
          expect([url, res.status]).toEqual([url, 404]);
        }
        expect((await call('delete', `${prefix}/${art.id}`, token)).status).toBe(404);
      }
      // A parent can't list another family's child.
      const other = await call('get', `/artworks?childId=${a.child.id}`, b.parent.accessToken);
      expect([other.status, other.body.code]).toEqual([404, 'child_not_found']);
      const all = await call('get', '/artworks', b.parent.accessToken).expect(200);
      expect(all.body.items).toEqual([]);
      // Malformed ids are just "not found".
      await call('get', '/artworks/../../etc/passwd', a.parent.accessToken).expect(404);
      await call('get', '/artworks/not-an-id/image', a.parent.accessToken).expect(404);
    });

    it('keeps tokens in their lane: child tokens on parent routes, parent tokens on child routes', async () => {
      const { kid, parent } = await family();
      const art = await uploadOk(kid.accessToken);
      expect((await call('get', '/artworks', kid.accessToken)).status).toBe(403);
      expect((await call('get', `/artworks/${art.id}/image`, kid.accessToken)).status).toBe(403);
      expect((await call('get', '/child-session/artworks', parent.accessToken)).status).toBe(403);
      expect((await upload(parent.accessToken, await smallJpeg())).status).toBe(403);
    });

    it('refuses the old parent token after entering child mode, and a locked parent area', async () => {
      const { oldParentToken, parent } = await family();
      const old = await call('get', '/artworks', oldParentToken);
      expect([old.status, old.body.code]).toEqual([401, 'session_mode_changed']);

      await sessions.updateOne(
        { _id: parent.refreshToken.split('.')[0] },
        { $set: { parentActiveAt: new Date(Date.now() - 10 * 60_000) } },
      );
      const locked = await call('get', '/artworks', parent.accessToken);
      expect([locked.status, locked.body.code]).toEqual([401, 'parent_locked']);
      expect((await call('get', '/artworks/usage', parent.accessToken)).status).toBe(401);
    });

    it('refuses revoked sessions and deactivated children', async () => {
      const { kid, parent, child, email } = await family();
      const art = await uploadOk(kid.accessToken);

      await call('post', `/children/${child.id}/deactivate`, parent.accessToken).expect(200);
      expect((await call('get', '/child-session/artworks', kid.accessToken)).status).toBe(401);
      expect((await upload(kid.accessToken, await smallJpeg())).status).toBe(401);
      // The parent still sees a deactivated child's artworks.
      await call('get', `/artworks/${art.id}`, parent.accessToken).expect(200);

      await call('post', `/children/${child.id}/activate`, parent.accessToken).expect(200);
      const device = await login(email);
      const kid2 = await enter(device.accessToken, child.id);
      await call('post', '/auth/logout', undefined, { refreshToken: kid2.refreshToken }).expect(204);
      expect((await call('get', `/child-session/artworks/${art.id}/image`, kid2.accessToken)).status).toBe(401);
    });
  });

  // ---------- deletion and cleanup ----------

  describe('deletion and cleanup', () => {
    it('deletes an artwork with its files and gives the quota back', async () => {
      const { kid, parent, parentId, child } = await family();
      const keep = await uploadOk(kid.accessToken);
      const drop = await uploadOk(kid.accessToken);
      const counterBefore = await counterOf();

      await call('delete', `/child-session/artworks/${drop.id}`, kid.accessToken).expect(204);
      await call('delete', `/child-session/artworks/${drop.id}`, kid.accessToken).expect(404);
      expect(filesOf(parentId, child.id)).toEqual([keep.id]);
      const dropBytes = drop.image.bytes + drop.thumbnail.bytes;
      expect(await counterOf()).toBe(counterBefore - dropBytes);
      expect(await childCounters(child.id)).toMatchObject({
        artworksCount: 1,
        artworkBytes: keep.image.bytes + keep.thumbnail.bytes,
      });

      // The parent may delete their child's artwork too.
      await call('delete', `/artworks/${keep.id}`, parent.accessToken).expect(204);
      expect(filesOf(parentId, child.id)).toEqual([]);
      expect(await userBytes(parentId)).toBe(0);
    });

    it("deleting a child deletes all of the child's artworks and files", async () => {
      const { kid, parent, parentId, child } = await family();
      await uploadOk(kid.accessToken);
      await uploadOk(kid.accessToken);
      const counterBefore = await counterOf();
      const bytes = await userBytes(parentId);
      expect(bytes).toBeGreaterThan(0);

      await call('delete', `/children/${child.id}`, parent.accessToken).expect(204);
      expect(await artworks.countDocuments({ childId: child.id })).toBe(0);
      expect(existsSync(path.join(storageRoot, parentId, child.id))).toBe(false);
      expect(await userBytes(parentId)).toBe(0);
      expect(await counterOf()).toBe(counterBefore - bytes);
    });

    it('the sweeper removes orphan files and old temp files, never files that have a record', async () => {
      const { kid, parentId, child } = await family();
      const kept = await uploadOk(kid.accessToken);
      const storage = app.get(ArtworkStorage);
      const orphan = { parentId, childId: child.id, artworkId: new Types.ObjectId().toHexString() };
      await storage.put(artworkKey(orphan, 'image'), Buffer.from('left over'));
      const fresh = { ...orphan, artworkId: new Types.ObjectId().toHexString() };
      await storage.put(artworkKey(fresh, 'image'), Buffer.from('upload in progress'));

      const old = new Date(Date.now() - 2 * 3600_000);
      for (const id of [orphan.artworkId, kept.id])
        utimesSync(path.join(storageRoot, parentId, child.id, id), old, old);

      const result = await app.get(ArtworksSweeper).sweep();
      expect(result.orphanArtworks).toBeGreaterThanOrEqual(1);
      const left = filesOf(parentId, child.id).sort();
      expect(left).toEqual([kept.id, fresh.artworkId].sort()); // recent orphan is within the grace period
      await download(`/child-session/artworks/${kept.id}/image`, kid.accessToken).expect(200);
    });

    it('reconciles the usage counters from the records', async () => {
      const { kid, parentId, child } = await family();
      const art = await uploadOk(kid.accessToken);
      await users.updateOne({ _id: parentId }, { $set: { artworkBytes: 999 } });
      await children.updateOne({ _id: child.id }, { $set: { artworksCount: 42, artworkBytes: 7 } });
      const summary = await app.get(ArtworksService).reconcileCounters();
      expect(summary.missingFiles).toBe(0);
      const bytes = art.image.bytes + art.thumbnail.bytes;
      expect(await userBytes(parentId)).toBe(bytes);
      expect(await childCounters(child.id)).toMatchObject({ artworksCount: 1, artworkBytes: bytes });
    });
  });

  // Synchronous handle for Promise.all bodies (filled before those tests run).
  let smallJpegSync: Buffer | null = null;
  beforeAll(async () => {
    smallJpegSync = await smallJpeg();
  });
});
