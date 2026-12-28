import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { MongoMemoryServer } from 'mongodb-memory-server';
import sharp from 'sharp';
import request from 'supertest';

import { createTestApp, TEST_CONSENT } from './create-test-app';

const BASE = '/creativity-api/v1';
const OPERATOR_KEY = 'test-operator-key-0123456789-abcdefghij';
const PASSWORD = 'correct horse battery';
const TEMPLATES = path.resolve(__dirname, '../../coloring/templates');
const template = (name: string) => readFileSync(path.join(TEMPLATES, name));
const TEDDY = template('animals/teddy-bear.svg');
const CAR = template('vehicles/happy-car.svg');
const FLOWER = template('nature/smiling-flower.svg');
const FOX = template('animals/fox-cub.svg');

let ipCounter = 1;
const freshIp = () => `10.9.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
let emailCounter = 1;

interface Summary {
  id: string;
  version: number;
  titleAr: string;
  category: string;
  difficulty: string;
  regionCount: number;
  hasPreview: boolean;
}

describe('Coloring templates (e2e)', () => {
  let mongo: MongoMemoryServer;
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let coloringRoot: string;
  let artworkRoot: string;
  let childToken: string;
  let parentToken: string;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    app = await createTestApp({
      NODE_ENV: 'test',
      MONGODB_URI: mongo.getUri(),
      API_BASE_PATH: '/creativity-api',
      CORS_ORIGINS: 'https://localhost',
      THROTTLE_LIMIT: '1000',
      OPERATOR_KEY_HASH: createHash('sha256').update(OPERATOR_KEY).digest('hex'),
    });
    http = request(app.getHttpServer());
    coloringRoot = process.env.COLORING_STORAGE_PATH!;
    artworkRoot = process.env.ARTWORK_STORAGE_PATH!;

    // A family: the child-mode token and a parent token (second device).
    const email = `coloring${emailCounter++}@example.com`;
    const reg = await call('post', '/auth/register', undefined, {
      name: 'ولي أمر',
      email,
      password: PASSWORD,
      ...TEST_CONSENT,
    }).expect(201);
    const child = await call('post', '/children', reg.body.accessToken, {
      displayName: 'سلمى',
      dateOfBirth: '2018-03-14',
      avatarId: 'girl-1',
    }).expect(201);
    childToken = (await call('post', `/children/${child.body.id}/session`, reg.body.accessToken).expect(200)).body
      .accessToken;
    parentToken = (await call('post', '/auth/login', undefined, { email, password: PASSWORD }).expect(200)).body
      .accessToken;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  // ---------- helpers ----------

  type Method = 'get' | 'post' | 'patch';
  function call(method: Method, url: string, token?: string, body?: object) {
    let req = http[method](`${BASE}${url}`).set('X-Forwarded-For', freshIp());
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  }
  const operator = (method: Method, url: string, key = OPERATOR_KEY) =>
    http[method](`${BASE}/operator/coloring${url}`).set('X-Forwarded-For', freshIp()).set('X-Operator-Key', key);
  const upload = (url: string, svg: Buffer, fields: Record<string, string> = {}) => {
    let req = operator('post', url);
    for (const [name, value] of Object.entries(fields)) req = req.field(name, value);
    return req.attach('svg', svg, { filename: 'template.svg', contentType: 'image/svg+xml' });
  };
  const library = async (query = '', token = childToken): Promise<{ items: Summary[]; nextCursor: string | null }> =>
    (await call('get', `/coloring/templates${query}`, token).expect(200)).body;
  const filesUnder = (dir: string): string[] =>
    existsSync(dir) ? (readdirSync(dir, { recursive: true, encoding: 'utf8' }) as string[]) : [];
  const storedFiles = () =>
    filesUnder(coloringRoot).filter((f) => !f.startsWith('.tmp') && /\.(json|webp|svg)$/.test(f));

  // ---------- operator access ----------

  it('operator routes are invisible without the right key (and to family tokens)', async () => {
    await http.get(`${BASE}/operator/coloring/templates`).set('X-Forwarded-For', freshIp()).expect(404);
    await operator('get', '/templates', 'wrong-key-wrong-key-wrong-key').expect(404);
    await call('get', '/operator/coloring/templates', parentToken).expect(404);
    await upload('/validate', TEDDY).set('X-Operator-Key', 'nope').expect(404);
  });

  it('the library needs a session (child or parent)', async () => {
    await call('get', '/coloring/templates').expect(401);
    await call('get', '/coloring/templates/teddy-bear/versions/1/model').expect(401);
    await call('get', '/coloring/templates', childToken).expect(200);
    await call('get', '/coloring/templates', parentToken).expect(200);
  });

  // ---------- validation ----------

  it('validates a template without saving anything; the preview is rendered from the model', async () => {
    const res = await upload('/validate', TEDDY).expect(200);
    expect(res.body).toMatchObject({
      valid: true,
      regionCount: 20,
      smallRegions: [],
      warnings: [],
      hints: { slug: 'teddy-bear', category: 'animals', difficulty: 'easy', titleAr: 'الدبدوب اللطيف' },
    });
    const image = await upload('/validate?preview=true', TEDDY).buffer(true).expect(200);
    expect(image.headers['content-type']).toBe('image/webp');
    const meta = await sharp(image.body as Buffer).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 400, height: 500 });
    expect(storedFiles()).toEqual([]);
  });

  it('refuses malicious or broken SVG with a clear code and stores nothing', async () => {
    const bad: [string, string][] = [
      [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><script>alert(1)</script></svg>',
        'svg_text_not_allowed',
      ],
      [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" onload="x()"><g id="regions"/></svg>',
        'svg_attribute_not_allowed',
      ],
      ['<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg/>', 'svg_doctype_not_allowed'],
      [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000"><g id="regions"><foreignObject/></g></svg>',
        'svg_element_not_allowed',
      ],
      [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000"><g id="regions"><path id="r-a" d="M1,1 L50,50" /></g></svg>',
        'svg_open_region',
      ],
      [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000"><g id="regions"><path id="r-a" transform="scale(9)" d="M1,1 L50,50 Z"/></g></svg>',
        'svg_attribute_not_allowed',
      ],
    ];
    for (const [svg, code] of bad) {
      const res = await upload('/validate', Buffer.from(svg)).expect(400);
      expect(res.body.code).toBe(code);
      const created = await upload('/templates', Buffer.from(svg), {
        slug: 'bad-one',
        titleAr: 'سيئ',
        titleEn: 'Bad',
        category: 'animals',
        difficulty: 'easy',
      }).expect(400);
      expect(created.body.code).toBe(code);
    }
    // The message names the problem, never echoes the file.
    const res = await upload('/validate', Buffer.from(bad[0][0])).expect(400);
    expect(JSON.stringify(res.body)).not.toContain('alert');
    await operator('post', '/validate').expect(400);
    expect(storedFiles()).toEqual([]);
    await operator('get', '/templates/bad-one').expect(404);
  });

  it('refuses files over the size limit', async () => {
    const res = await upload('/validate', Buffer.alloc(301 * 1024, 0x20)).expect(413);
    expect(res.body.code).toBe('payload_too_large');
  });

  // ---------- adding templates ----------

  it('adds a template hidden; it shows in the library only after activation (no rebuild, no redeploy)', async () => {
    const created = await upload('/templates', TEDDY, { sortOrder: '10' }).expect(201);
    expect(created.body).toMatchObject({
      id: 'teddy-bear',
      titleAr: 'الدبدوب اللطيف',
      category: 'animals',
      difficulty: 'easy',
      active: false,
      currentVersion: 1,
      regionCount: 20,
      hasPreview: true,
      sortOrder: 10,
    });
    expect((await library()).items.map((i) => i.id)).not.toContain('teddy-bear');

    await operator('post', '/templates/teddy-bear/activate').expect(200);
    const items = (await library()).items;
    expect(items).toEqual([
      expect.objectContaining({ id: 'teddy-bear', version: 1, regionCount: 20, difficulty: 'easy', hasPreview: true }),
    ]);
    // Same slug again: conflict, nothing replaced.
    const again = await upload('/templates', TEDDY).expect(409);
    expect(again.body.code).toBe('slug_taken');
  });

  it('form fields override the data-* attributes and are validated', async () => {
    await upload('/templates', CAR, { slug: 'Bad Slug' }).expect(400);
    await upload('/templates', CAR, { category: 'robots' }).expect(400);
    await upload('/templates', CAR, { titleAr: '<b>x</b>' }).expect(400);
    const res = await upload('/templates', CAR, { titleAr: 'سيارة حمراء', sortOrder: '20' }).expect(201);
    expect(res.body).toMatchObject({ id: 'happy-car', titleAr: 'سيارة حمراء', category: 'vehicles' });
    await operator('post', '/templates/happy-car/activate').expect(200);
    await upload('/templates', FLOWER, { sortOrder: '30' }).expect(201);
    await operator('post', '/templates/smiling-flower/activate').expect(200);
    await upload('/templates', FOX, { sortOrder: '5' }).expect(201);
    await operator('post', '/templates/fox-cub/activate').expect(200);
  });

  // ---------- reading ----------

  it('lists in sort order with filters, pages and cache headers (ETag → 304)', async () => {
    expect((await library()).items.map((i) => i.id)).toEqual(['fox-cub', 'teddy-bear', 'happy-car', 'smiling-flower']);
    expect((await library('?category=animals')).items.map((i) => i.id)).toEqual(['fox-cub', 'teddy-bear']);
    expect((await library('?difficulty=easy')).items.map((i) => i.id)).toEqual([
      'teddy-bear',
      'happy-car',
      'smiling-flower',
    ]);
    expect((await library('?category=animals&difficulty=medium')).items.map((i) => i.id)).toEqual(['fox-cub']);
    await call('get', '/coloring/templates?category=robots', childToken).expect(400);

    const first = await library('?limit=3');
    expect(first.items).toHaveLength(3);
    const second = await library(`?limit=3&cursor=${first.nextCursor}`);
    expect(second.items.map((i) => i.id)).toEqual(['smiling-flower']);
    expect(second.nextCursor).toBeNull();
    await call('get', '/coloring/templates?cursor=zzzz', childToken).expect(400);

    const res = await call('get', '/coloring/templates', childToken).expect(200);
    expect(res.headers['cache-control']).toBe('private, no-cache');
    expect(res.headers.etag).toBeTruthy();
    await call('get', '/coloring/templates', childToken).set('If-None-Match', res.headers.etag).expect(304);
  });

  it('serves the normalized model and the preview, immutable, to children and parents', async () => {
    const res = await call('get', '/coloring/templates/teddy-bear/versions/1/model', childToken).expect(200);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.headers['cache-control']).toBe('private, max-age=31536000, immutable');
    const model = res.body;
    expect(model).toMatchObject({ schema: 1, slug: 'teddy-bear', version: 1, viewBox: [0, 0, 800, 1000] });
    expect(model.regions).toHaveLength(20);
    expect(model.regions[0]).toEqual({ id: 'r-sky', d: expect.stringMatching(/^M/), suggested: '#e3f2fd' });
    const detail = (await operator('get', '/templates/teddy-bear').expect(200)).body;
    expect(createHash('sha256').update(JSON.stringify(model)).digest('hex')).toBe(detail.versions[0].sha256);

    await call('get', '/coloring/templates/teddy-bear/versions/1/model', parentToken).expect(200);
    const preview = await call('get', '/coloring/templates/teddy-bear/versions/1/preview', childToken)
      .buffer(true)
      .expect(200);
    expect(preview.headers['content-type']).toBe('image/webp');
  });

  it('answers the same 404 for unknown slugs, versions and malformed ids', async () => {
    for (const url of [
      '/coloring/templates/no-such/versions/1/model',
      '/coloring/templates/teddy-bear/versions/9/model',
      '/coloring/templates/teddy-bear/versions/0/model',
      '/coloring/templates/teddy-bear/versions/abc/model',
      '/coloring/templates/..%2F..%2Fetc/versions/1/model',
      '/coloring/templates/teddy-bear/versions/1/preview.webp',
    ]) {
      const res = await call('get', url, childToken).expect(404);
      if (res.body.code) expect(res.body.code).toBe('coloring_template_not_found');
    }
  });

  it('never serves the original SVG; files live only in the coloring folder', async () => {
    for (const url of ['/source', '/source.svg', '/svg']) {
      await call('get', `/coloring/templates/teddy-bear/versions/1${url}`, childToken).expect(404);
      await operator('get', `/templates/teddy-bear/versions/1${url}`).expect(404);
    }
    const files = storedFiles().map((f) => f.split(path.sep).slice(1).join('/'));
    expect(files).toEqual(expect.arrayContaining(['1/model.json', '1/preview.webp', '1/source.svg']));
    expect(filesUnder(artworkRoot).filter((f) => !f.startsWith('.tmp'))).toEqual([]);
  });

  // ---------- versions, rollback, hiding ----------

  it('a new version becomes current; older versions stay readable; rollback works', async () => {
    const v2svg = Buffer.from(TEDDY.toString('utf8').replace('#e3f2fd', '#fff3e0'));
    const added = await upload('/templates/teddy-bear/versions', v2svg).expect(201);
    expect(added.body).toMatchObject({ id: 'teddy-bear', version: 2, currentVersion: 2 });
    expect((await library('?category=animals')).items.find((i) => i.id === 'teddy-bear')!.version).toBe(2);

    // Drafts made on version 1 keep working.
    const v1 = (await call('get', '/coloring/templates/teddy-bear/versions/1/model', childToken).expect(200)).body;
    const v2 = (await call('get', '/coloring/templates/teddy-bear/versions/2/model', childToken).expect(200)).body;
    expect(v1.regions[0].suggested).toBe('#e3f2fd');
    expect(v2.regions[0].suggested).toBe('#fff3e0');

    // A version that is not made current.
    const v3 = await upload('/templates/teddy-bear/versions', TEDDY, { makeCurrent: 'false' }).expect(201);
    expect(v3.body).toMatchObject({ version: 3, currentVersion: 2 });

    await operator('post', '/templates/teddy-bear/current').send({ version: 1 }).expect(200);
    expect((await library('?category=animals')).items.find((i) => i.id === 'teddy-bear')!.version).toBe(1);
    await operator('post', '/templates/teddy-bear/current').send({ version: 7 }).expect(404);
    await operator('post', '/templates/teddy-bear/current').send({ version: 'x' }).expect(400);

    const detail = (await operator('get', '/templates/teddy-bear').expect(200)).body;
    expect(detail.versions.map((v: { version: number }) => v.version)).toEqual([3, 2, 1]);

    // An invalid new version changes nothing.
    await upload('/templates/teddy-bear/versions', Buffer.from('<svg/>')).expect(400);
    await upload('/templates/no-such/versions', TEDDY).expect(404);
    expect((await operator('get', '/templates/teddy-bear').expect(200)).body.versions).toHaveLength(3);
  });

  it('hiding a template removes it from the library, but its models still open (drafts)', async () => {
    await operator('post', '/templates/happy-car/deactivate').expect(200);
    expect((await library()).items.map((i) => i.id)).not.toContain('happy-car');
    await call('get', '/coloring/templates/happy-car/versions/1/model', childToken).expect(200);
    const hidden = (await operator('get', '/templates?active=false').expect(200)).body;
    expect(hidden.map((t: { id: string }) => t.id)).toEqual(['happy-car']);
    await operator('post', '/templates/happy-car/activate').expect(200);
    expect((await library()).items.map((i) => i.id)).toContain('happy-car');
  });

  it('the operator edits details (and cannot delete)', async () => {
    const res = await operator('patch', '/templates/smiling-flower')
      .send({ titleAr: 'زهرة الشمس', sortOrder: 1, difficulty: 'easy' })
      .expect(200);
    expect(res.body).toMatchObject({ titleAr: 'زهرة الشمس', sortOrder: 1 });
    await operator('patch', '/templates/smiling-flower').send({ slug: 'renamed' }).expect(400);
    await operator('patch', '/templates/smiling-flower').send({ category: 'robots' }).expect(400);
    expect((await library()).items[0]).toMatchObject({ id: 'smiling-flower', titleAr: 'زهرة الشمس' });
    await http
      .delete(`${BASE}/operator/coloring/templates/smiling-flower`)
      .set('X-Forwarded-For', freshIp())
      .set('X-Operator-Key', OPERATOR_KEY)
      .expect(404);
  });

  it('family tokens cannot manage templates', async () => {
    await call('post', '/operator/coloring/templates/teddy-bear/deactivate', parentToken).expect(404);
    await call('post', '/coloring/templates', childToken, {}).expect(404);
  });
});
