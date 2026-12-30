import { createHash } from 'node:crypto';

import { getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { type Model, Types } from 'mongoose';
import sharp from 'sharp';
import request from 'supertest';

import { Artwork, ArtworkHide, ArtworkReaction, ArtworkReport } from '../src/artworks/artwork.schema';
import { ArtworksService } from '../src/artworks/artworks.service';
import { ArtworkSocialService } from '../src/artworks/social/artwork-social.service';
import { Child } from '../src/children/child.schema';
import { TERMS_VERSION } from '../src/legal/terms';
import { User } from '../src/users/user.schema';

import { createTestApp, TEST_CONSENT } from './create-test-app';

const BASE = '/creativity-api/v1';
const PASSWORD = 'correct horse battery';
const OPERATOR_KEY = 'test-operator-key-0123456789-abcdefghij';
const NOTICE = { acknowledgedNotice: true, noticeVersion: 1 };

let ipCounter = 1;
const freshIp = () => `10.5.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
let emailCounter = 1;
const freshEmail = () => `pub-parent${emailCounter++}@example.com`;

interface Publication {
  state: string;
  revision: number;
  contentVersion: number;
  blocked: boolean;
  rejectionReason: string | null;
  publishedAt: string | null;
  unpublishedBy: string | null;
}
interface ArtworkBody {
  id: string;
  title: string;
  publication: Publication;
  reactions: { counts: Record<string, number>; total: number };
}
interface ExploreItem {
  id: string;
  title: string;
  artist: { nickname: string; avatarId: string };
  reactions: { counts: Record<string, number>; total: number; mine: string[] };
  isMine: boolean;
}

describe('Publication, Explore, reactions and reports (e2e)', () => {
  let mongo: MongoMemoryServer;
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let artworks: Model<Artwork>;
  let reactions: Model<ArtworkReaction>;
  let reports: Model<ArtworkReport>;
  let hides: Model<ArtworkHide>;
  let children: Model<Child>;
  let users: Model<User>;
  let jpeg: Buffer;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    app = await createTestApp({
      NODE_ENV: 'test',
      MONGODB_URI: mongo.getUri(),
      API_BASE_PATH: '/creativity-api',
      CORS_ORIGINS: 'https://localhost',
      THROTTLE_LIMIT: '5000',
      PUBLICATION_REQUESTS_PER_HOUR: '5',
      OPERATOR_KEY_HASH: createHash('sha256').update(OPERATOR_KEY).digest('hex'),
    });
    http = request(app.getHttpServer());
    artworks = app.get(getModelToken(Artwork.name));
    reactions = app.get(getModelToken(ArtworkReaction.name));
    reports = app.get(getModelToken(ArtworkReport.name));
    hides = app.get(getModelToken(ArtworkHide.name));
    children = app.get(getModelToken(Child.name));
    users = app.get(getModelToken(User.name));
    jpeg = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#e07a3a' } })
      .jpeg()
      .toBuffer();
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  // ---------- helpers ----------

  type Method = 'get' | 'post' | 'patch' | 'delete' | 'put';
  const call = (method: Method, url: string, token?: string, body?: object) => {
    let req = http[method](`${BASE}${url}`).set('X-Forwarded-For', freshIp());
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  const operator = (method: 'get' | 'post', url: string, key = OPERATOR_KEY) =>
    http[method](`${BASE}/operator${url}`).set('X-Forwarded-For', freshIp()).set('X-Operator-Key', key);

  async function register() {
    const email = freshEmail();
    const res = await call('post', '/auth/register', undefined, {
      name: 'ولي أمر',
      email,
      password: PASSWORD,
      ...TEST_CONSENT,
    });
    expect(res.status).toBe(201);
    return { email, accessToken: res.body.accessToken as string, userId: res.body.user.id as string };
  }
  async function login(email: string): Promise<string> {
    const res = await call('post', '/auth/login', undefined, { email, password: PASSWORD });
    expect(res.status).toBe(200);
    return res.body.accessToken;
  }
  async function addChild(token: string, name: string): Promise<string> {
    const res = await call('post', '/children', token, {
      displayName: name,
      dateOfBirth: '2017-05-02',
      avatarId: 'girl-1',
    });
    expect(res.status).toBe(201);
    return res.body.id;
  }
  async function enter(token: string, childId: string): Promise<string> {
    const res = await call('post', `/children/${childId}/session`, token);
    expect(res.status).toBe(200);
    return res.body.accessToken;
  }

  /** One parent device stays in parent mode; one device per child in child mode. */
  async function family(names = ['سلمى']) {
    const first = await register();
    const childIds: string[] = [];
    const kids: string[] = [];
    for (const name of names) {
      const id = await addChild(first.accessToken, name);
      childIds.push(id);
      kids.push(await enter(await login(first.email), id));
    }
    return { email: first.email, parentId: first.userId, parent: await login(first.email), childIds, kids };
  }

  async function uploadArt(kid: string, title = 'شمس وبحر', category = 'drawing'): Promise<ArtworkBody> {
    const res = await http
      .post(`${BASE}/child-session/artworks`)
      .set('X-Forwarded-For', freshIp())
      .set('Authorization', `Bearer ${kid}`)
      .field('title', title)
      .field('category', category)
      .field('clientUploadId', crypto.randomUUID())
      .attach('image', jpeg, { filename: 'a.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(201);
    return res.body;
  }

  const requestPublication = (kid: string, id: string) =>
    call('post', `/child-session/artworks/${id}/publication-request`, kid);
  const decision = (art: ArtworkBody) => ({
    revision: art.publication.revision,
    contentVersion: art.publication.contentVersion,
  });
  const approve = (parent: string, art: ArtworkBody, extra: object = NOTICE) =>
    call('post', `/artworks/${art.id}/approve`, parent, { ...decision(art), ...extra });

  /** Uploads, requests and approves: a published artwork. */
  async function published(
    fam: { parent: string; kids: string[] },
    title?: string,
    kidIndex = 0,
  ): Promise<ArtworkBody> {
    const art = await uploadArt(fam.kids[kidIndex], title);
    const pending = (await requestPublication(fam.kids[kidIndex], art.id).expect(200)).body as ArtworkBody;
    return (await approve(fam.parent, pending).expect(200)).body;
  }

  const feed = async (kid: string, query = '') =>
    (await call('get', `/explore/artworks${query}`, kid).expect(200)).body as {
      items: ExploreItem[];
      nextCursor: string | null;
    };
  const feedIds = async (kid: string, query = '') => (await feed(kid, query)).items.map((i) => i.id);

  // ---------- lifecycle ----------

  describe('publication lifecycle', () => {
    it('new artworks are private and not in Explore; the parent approves with the privacy notice', async () => {
      const fam = await family();
      const viewer = await family(['يوسف']);
      const art = await uploadArt(fam.kids[0]);
      expect(art.publication).toMatchObject({ state: 'private', revision: 0, contentVersion: 1, blocked: false });
      expect(await feedIds(viewer.kids[0])).not.toContain(art.id);

      const pending = (await requestPublication(fam.kids[0], art.id).expect(200)).body as ArtworkBody;
      expect(pending.publication.state).toBe('pending');
      expect(await feedIds(viewer.kids[0])).not.toContain(art.id);

      // The notice must be acknowledged, and in its current version.
      await approve(fam.parent, pending, {}).expect(400);
      await approve(fam.parent, pending, { acknowledgedNotice: false, noticeVersion: 1 }).expect(400);
      const old = await approve(fam.parent, pending, { acknowledgedNotice: true, noticeVersion: 0 }).expect(400);
      expect(old.body.code).toBe('notice_outdated');

      const done = (await approve(fam.parent, pending).expect(200)).body as ArtworkBody;
      expect(done.publication.state).toBe('published');
      expect(done.publication.publishedAt).toBeTruthy();
      expect(await feedIds(viewer.kids[0])).toContain(art.id);
      // The artist sees it too, marked as their own.
      const own = (await feed(fam.kids[0])).items.find((i) => i.id === art.id);
      expect(own?.isMine).toBe(true);

      const history = (await call('get', `/artworks/${art.id}/history`, fam.parent).expect(200)).body;
      expect(history.map((e: { action: string }) => e.action)).toEqual(['request', 'approve']);
      expect(history[1]).toMatchObject({ actor: 'parent', from: 'pending', to: 'published', noticeVersion: 1 });
    });

    it('refuses stale decisions: an edit after the parent opened it, or an older revision', async () => {
      const fam = await family();
      const art = await uploadArt(fam.kids[0]);
      const pending = (await requestPublication(fam.kids[0], art.id).expect(200)).body as ArtworkBody;
      // The child edits while the parent looks at the old version.
      const edited = (
        await call('patch', `/child-session/artworks/${art.id}`, fam.kids[0], { title: 'عنوان جديد' }).expect(200)
      ).body as ArtworkBody;
      expect(edited.publication.state).toBe('pending');
      expect(edited.publication.contentVersion).toBe(2);
      const changed = await approve(fam.parent, pending).expect(409);
      expect(changed.body.code).toBe('content_changed');

      // Withdrawn and requested again: same content, newer revision.
      await call('delete', `/child-session/artworks/${art.id}/publication-request`, fam.kids[0]).expect(200);
      const again = (await requestPublication(fam.kids[0], art.id).expect(200)).body as ArtworkBody;
      const stale = await approve(fam.parent, edited).expect(409);
      expect(stale.body.code).toBe('stale_decision');

      // Concurrent approve + reject on the same revision: exactly one wins.
      const results = await Promise.all([
        approve(fam.parent, again),
        call('post', `/artworks/${art.id}/reject`, fam.parent, { ...decision(again), reason: 'unclear_image' }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      const history = (await call('get', `/artworks/${art.id}/history`, fam.parent).expect(200)).body as unknown[];
      // request, edit, withdraw, request, one decision: nothing from the losing decision.
      expect(history).toHaveLength(5);
    });

    it('editing a published artwork takes it out of Explore until approved again', async () => {
      const fam = await family();
      const viewer = await family(['ليلى']);
      const art = await published(fam);
      expect(await feedIds(viewer.kids[0])).toContain(art.id);
      const edited = (
        await call('patch', `/child-session/artworks/${art.id}`, fam.kids[0], { description: 'وصف' }).expect(200)
      ).body as ArtworkBody;
      expect(edited.publication.state).toBe('pending');
      expect(await feedIds(viewer.kids[0])).not.toContain(art.id);
      await call('get', `/explore/artworks/${art.id}`, viewer.kids[0]).expect(404);
      await approve(fam.parent, edited).expect(200);
      expect(await feedIds(viewer.kids[0])).toContain(art.id);
    });

    it('rejects with a predefined reason; the child can ask again', async () => {
      const fam = await family();
      const art = await uploadArt(fam.kids[0]);
      const pending = (await requestPublication(fam.kids[0], art.id).expect(200)).body as ArtworkBody;
      await call('post', `/artworks/${art.id}/reject`, fam.parent, {
        ...decision(pending),
        reason: 'my own words',
      }).expect(400);
      const rejected = (
        await call('post', `/artworks/${art.id}/reject`, fam.parent, {
          ...decision(pending),
          reason: 'personal_info',
        }).expect(200)
      ).body as ArtworkBody;
      expect(rejected.publication).toMatchObject({ state: 'rejected', rejectionReason: 'personal_info' });
      const child = (await call('get', `/child-session/artworks/${art.id}`, fam.kids[0]).expect(200))
        .body as ArtworkBody;
      expect(child.publication.rejectionReason).toBe('personal_info');
      await requestPublication(fam.kids[0], art.id).expect(200);
    });

    it('the parent can unpublish at once; invalid transitions are 409 with the current state', async () => {
      const fam = await family();
      const viewer = await family(['مازن']);
      const art = await published(fam);
      await requestPublication(fam.kids[0], art.id).expect(409);
      const un = (await call('post', `/artworks/${art.id}/unpublish`, fam.parent).expect(200)).body as ArtworkBody;
      expect(un.publication).toMatchObject({ state: 'unpublished', unpublishedBy: 'parent' });
      expect(await feedIds(viewer.kids[0])).not.toContain(art.id);
      await call('get', `/explore/artworks/${art.id}/image`, viewer.kids[0]).expect(404);
      const again = await call('post', `/artworks/${art.id}/unpublish`, fam.parent).expect(409);
      expect(again.body).toMatchObject({ code: 'invalid_state', state: 'unpublished' });
    });

    it('only the own parent decides; children cannot approve; other families get 404', async () => {
      const fam = await family();
      const other = await family();
      const art = await uploadArt(fam.kids[0]);
      const pending = (await requestPublication(fam.kids[0], art.id).expect(200)).body as ArtworkBody;
      await approve(other.parent, pending).expect(404);
      await approve(fam.kids[0], pending).expect(403);
      await requestPublication(other.kids[0], art.id).expect(404);
      await call('get', `/artworks/${art.id}/history`, other.parent).expect(404);
    });

    it('limits publication requests to 5 per hour per child', async () => {
      const fam = await family();
      const arts: ArtworkBody[] = [];
      for (let i = 0; i < 6; i++) arts.push(await uploadArt(fam.kids[0]));
      for (const art of arts.slice(0, 5)) await requestPublication(fam.kids[0], art.id).expect(200);
      const limited = await requestPublication(fam.kids[0], arts[5].id).expect(429);
      expect(limited.body.code).toBe('publication_rate_limited');
      // A refused request (wrong state) does not use up the hourly allowance.
      await children.updateOne({ _id: fam.childIds[0] }, { $set: { publicationWindowCount: 4 } }).exec();
      await requestPublication(fam.kids[0], arts[0].id).expect(409);
      await requestPublication(fam.kids[0], arts[5].id).expect(200);
    });

    it("cannot publish when the artist's profile is deactivated", async () => {
      const fam = await family();
      const art = await uploadArt(fam.kids[0]);
      const pending = (await requestPublication(fam.kids[0], art.id).expect(200)).body as ArtworkBody;
      await call('post', `/children/${fam.childIds[0]}/deactivate`, fam.parent).expect(200);
      const res = await approve(fam.parent, pending).expect(409);
      expect(res.body.code).toBe('child_inactive');
    });

    it('summarizes states and reactions per child for the parent', async () => {
      const fam = await family(['أ', 'ب'].map((x) => `طفل ${x}`));
      await published(fam, 'واحد', 0);
      await uploadArt(fam.kids[1]);
      const summary = (await call('get', '/artworks/summary/publication', fam.parent).expect(200)).body;
      const byChild = Object.fromEntries(summary.children.map((c: { childId: string }) => [c.childId, c]));
      expect(byChild[fam.childIds[0]].states).toEqual({ published: 1 });
      expect(byChild[fam.childIds[1]].states).toEqual({ private: 1 });
      const filtered = (await call('get', '/artworks?state=published', fam.parent).expect(200)).body;
      expect(filtered.items).toHaveLength(1);
    });
  });

  // ---------- Explore ----------

  describe('Explore', () => {
    it('shows only nickname and avatar: no ids, ages, dates of birth or reaction authors', async () => {
      const fam = await family();
      const viewer = await family(['نور']);
      const art = await published(fam);
      await call('put', `/explore/artworks/${art.id}/reactions/love`, viewer.kids[0]).expect(200);
      const details = (await call('get', `/explore/artworks/${art.id}`, viewer.kids[0]).expect(200)).body;
      expect(Object.keys(details).sort()).toEqual(
        [
          'artist',
          'category',
          'description',
          'id',
          'image',
          'isMine',
          'publishedAt',
          'reactions',
          'thumbnail',
          'title',
        ].sort(),
      );
      expect(details.artist).toEqual({ nickname: 'سلمى', avatarId: 'girl-1' });
      const text = JSON.stringify((await call('get', '/explore/artworks', viewer.kids[0]).expect(200)).body);
      for (const secret of [
        fam.parentId,
        fam.childIds[0],
        viewer.childIds[0],
        '2017',
        'dateOfBirth',
        '"age"',
        '"key"',
        'parentId',
        'childId',
      ]) {
        expect(text).not.toContain(secret);
      }
    });

    it('serves shared images with private no-store headers, only while published', async () => {
      const fam = await family();
      const viewer = await family(['هدى']);
      const art = await published(fam);
      const res = await call('get', `/explore/artworks/${art.id}/thumbnail`, viewer.kids[0]).expect(200);
      expect(res.headers['cache-control']).toBe('private, no-store');
      expect(res.headers['vary']).toMatch(/Authorization/);
      expect(res.headers['content-type']).toBe('image/webp');
      await call('get', `/explore/artworks/${art.id}/image`).expect(401);
      // Parent tokens can't use Explore (children only).
      await call('get', `/explore/artworks/${art.id}/image`, viewer.parent).expect(403);
      // Private artworks of others are never reachable through Explore.
      const priv = await uploadArt(fam.kids[0]);
      await call('get', `/explore/artworks/${priv.id}/image`, viewer.kids[0]).expect(404);
      await call('get', `/explore/artworks/${priv.id}`, viewer.kids[0]).expect(404);
    });

    it('sorts by recent and popular, filters by category, and searches titles safely', async () => {
      const fam = await family();
      const viewer = await family(['رامي']);
      const tag = `tag${Date.now()}`;
      const a = await published(fam, `${tag} أ`);
      const b = await published(fam, `${tag} ب`);
      await call('put', `/explore/artworks/${a.id}/reactions/star`, viewer.kids[0]).expect(200);
      await call('put', `/explore/artworks/${a.id}/reactions/wow`, viewer.kids[0]).expect(200);
      const recent = await feedIds(viewer.kids[0], `?q=${encodeURIComponent(tag)}`);
      expect(recent).toEqual([b.id, a.id]);
      const popular = await feedIds(viewer.kids[0], `?sort=popular&q=${encodeURIComponent(tag)}`);
      expect(popular).toEqual([a.id, b.id]);
      expect(await feedIds(viewer.kids[0], `?category=stories&q=${encodeURIComponent(tag)}`)).toEqual([]);
      // Regex characters are searched literally.
      expect(await feedIds(viewer.kids[0], `?q=${encodeURIComponent('.*')}`)).toEqual([]);
      await call('get', `/explore/artworks?sort=featured`, viewer.kids[0]).expect(400);
      await call('get', `/explore/artworks?q=${'x'.repeat(41)}`, viewer.kids[0]).expect(400);
    });

    it('pages with stable cursors in both sorts', async () => {
      const fam = await family();
      const viewer = await family(['سما']);
      const tag = `page${Date.now()}`;
      const ids: string[] = [];
      for (let i = 0; i < 5; i++) ids.unshift((await published(fam, `${tag} ${i}`)).id);
      for (const sort of ['recent', 'popular']) {
        const seen: string[] = [];
        let cursor: string | null = null;
        do {
          const query = `?sort=${sort}&limit=2&q=${tag}${cursor ? `&cursor=${cursor}` : ''}`;
          const page = await feed(viewer.kids[0], query);
          seen.push(...page.items.map((i) => i.id));
          cursor = page.nextCursor;
        } while (cursor);
        expect(seen).toEqual(ids);
      }
      await call('get', '/explore/artworks?cursor=bm9wZQ', viewer.kids[0]).expect(400);
    });
  });

  // ---------- reactions ----------

  describe('reactions', () => {
    it('one reaction per type per child, idempotent, never on own artworks', async () => {
      const fam = await family();
      const viewer = await family(['زياد']);
      const art = await published(fam);
      const first = (await call('put', `/explore/artworks/${art.id}/reactions/love`, viewer.kids[0]).expect(200)).body;
      const second = (await call('put', `/explore/artworks/${art.id}/reactions/love`, viewer.kids[0]).expect(200)).body;
      expect(first).toEqual({ counts: { love: 1 }, total: 1, mine: ['love'] });
      expect(second).toEqual(first);
      await call('put', `/explore/artworks/${art.id}/reactions/like`, viewer.kids[0]).expect(400);
      const own = await call('put', `/explore/artworks/${art.id}/reactions/love`, fam.kids[0]).expect(403);
      expect(own.body.code).toBe('own_artwork');
      const removed = (await call('delete', `/explore/artworks/${art.id}/reactions/love`, viewer.kids[0]).expect(200))
        .body;
      expect(removed).toEqual({ counts: {}, total: 0, mine: [] });
      // Removing again never goes negative.
      const again = (await call('delete', `/explore/artworks/${art.id}/reactions/love`, viewer.kids[0]).expect(200))
        .body;
      expect(again.total).toBe(0);
    });

    it('stays exact under concurrent adds and removes from many children', async () => {
      const fam = await family();
      const viewers = await family(['١', '٢', '٣', '٤', '٥', '٦'].map((n) => `طفل ${n}`));
      const art = await published(fam);
      const ops = viewers.kids.flatMap((kid, i) => [
        call('put', `/explore/artworks/${art.id}/reactions/star`, kid),
        call('put', `/explore/artworks/${art.id}/reactions/star`, kid),
        call('put', `/explore/artworks/${art.id}/reactions/colors`, kid),
        i % 2 === 0
          ? call('delete', `/explore/artworks/${art.id}/reactions/colors`, kid)
          : call('get', '/explore/artworks', kid),
      ]);
      await Promise.all(ops);
      // Whatever order they ran in, the stored counts equal the reaction records.
      const truth = await reactions.countDocuments({ artworkId: new Types.ObjectId(art.id) }).exec();
      const stored = await artworks.findById(art.id).lean().exec();
      const stars = await reactions.countDocuments({ artworkId: new Types.ObjectId(art.id), type: 'star' }).exec();
      expect(stars).toBe(6);
      expect(stored!.reactionTotal).toBe(truth);
      expect(stored!.reactions.star).toBe(6);
      expect(stored!.reactions.colors).toBe(truth - 6);
      expect(stored!.reactions.colors).toBeGreaterThanOrEqual(0);
    });

    it('concurrent recounts converge on the records (a stale recount never overwrites a newer one)', async () => {
      const fam = await family();
      const art = await published(fam);
      const social = app.get(ArtworkSocialService);
      const id = new Types.ObjectId(art.id);
      // Records change while many recounts run; the sequence check keeps only the newest result.
      await Promise.all(
        Array.from({ length: 12 }, async (_, i) => {
          await reactions.create({ artworkId: id, childId: new Types.ObjectId(), type: 'wow' });
          if (i % 3 === 0) await reactions.deleteOne({ artworkId: id, type: 'wow' }).exec();
          await social.sync(id);
        }),
      );
      await social.sync(id);
      const truth = await reactions.countDocuments({ artworkId: id }).exec();
      const stored = await artworks.findById(art.id).lean().exec();
      expect(stored!.reactionTotal).toBe(truth);
      expect(stored!.reactions.wow).toBe(truth);
      expect(stored!.reactionCountedSeq).toBe(stored!.reactionSeq);
    });

    it('no reactions on unpublished or deleted artworks; deleting an artwork removes its reactions', async () => {
      const fam = await family();
      const viewer = await family(['سيف']);
      const art = await published(fam);
      await call('put', `/explore/artworks/${art.id}/reactions/wow`, viewer.kids[0]).expect(200);
      await call('post', `/artworks/${art.id}/unpublish`, fam.parent).expect(200);
      await call('put', `/explore/artworks/${art.id}/reactions/star`, viewer.kids[0]).expect(404);
      await call('delete', `/child-session/artworks/${art.id}`, fam.kids[0]).expect(204);
      expect(await reactions.countDocuments({ artworkId: new Types.ObjectId(art.id) }).exec()).toBe(0);
      await call('put', `/explore/artworks/${art.id}/reactions/star`, viewer.kids[0]).expect(404);
    });

    it("deleting a child removes the child's reactions elsewhere and recounts those artworks", async () => {
      const fam = await family();
      const viewer = await family(['بسمة', 'كريم']);
      const art = await published(fam);
      await call('put', `/explore/artworks/${art.id}/reactions/love`, viewer.kids[0]).expect(200);
      await call('put', `/explore/artworks/${art.id}/reactions/love`, viewer.kids[1]).expect(200);
      await call('delete', `/children/${viewer.childIds[0]}`, viewer.parent).expect(204);
      const stored = await artworks.findById(art.id).lean().exec();
      expect(stored!.reactions.love).toBe(1);
      expect(await reactions.countDocuments({ childId: new Types.ObjectId(viewer.childIds[0]) }).exec()).toBe(0);
    });

    it('reconciliation repairs counts, orphan reactions, reports and hides', async () => {
      const fam = await family();
      const viewer = await family(['عمر']);
      const art = await published(fam);
      await call('put', `/explore/artworks/${art.id}/reactions/artist`, viewer.kids[0]).expect(200);
      // Simulated crash damage: wrong cached counts and records pointing at nothing.
      await artworks.updateOne({ _id: art.id }, { $set: { reactionTotal: 42, 'reactions.artist': 42 } }).exec();
      const ghostArtwork = new Types.ObjectId();
      const ghostChild = new Types.ObjectId();
      await reactions.create({
        artworkId: ghostArtwork,
        childId: new Types.ObjectId(viewer.childIds[0]),
        type: 'love',
      });
      await reactions.create({ artworkId: new Types.ObjectId(art.id), childId: ghostChild, type: 'love' });
      await reports.create({
        artworkId: ghostArtwork,
        reporterChildId: ghostChild,
        reporterParentId: ghostChild,
        reason: 'other',
      });
      await hides.create({ childId: ghostChild, artworkId: ghostArtwork });

      const result = await app.get(ArtworkSocialService).reconcile();
      expect(result.orphanReactions).toBeGreaterThanOrEqual(2);
      expect(result.orphanReports).toBeGreaterThanOrEqual(1);
      const stored = await artworks.findById(art.id).lean().exec();
      expect(stored!.reactionTotal).toBe(1);
      expect(stored!.reactions.artist).toBe(1);
      expect(await hides.countDocuments({ artworkId: ghostArtwork }).exec()).toBe(0);
    });
  });

  // ---------- deactivated artists ----------

  describe('deactivated children', () => {
    it("a deactivated artist's artworks leave Explore at once: feed, details, images, reactions", async () => {
      const fam = await family();
      const viewer = await family(['دينا']);
      const art = await published(fam);
      await call('post', `/children/${fam.childIds[0]}/deactivate`, fam.parent).expect(200);
      expect(await feedIds(viewer.kids[0])).not.toContain(art.id);
      await call('get', `/explore/artworks/${art.id}`, viewer.kids[0]).expect(404);
      await call('get', `/explore/artworks/${art.id}/image`, viewer.kids[0]).expect(404);
      await call('get', `/explore/artworks/${art.id}/thumbnail`, viewer.kids[0]).expect(404);
      await call('put', `/explore/artworks/${art.id}/reactions/love`, viewer.kids[0]).expect(404);
      // Reactivated: back, still published.
      await call('post', `/children/${fam.childIds[0]}/activate`, fam.parent).expect(200);
      expect(await feedIds(viewer.kids[0])).toContain(art.id);
    });

    it('does not trust the copied status alone: a stale childActive is caught and repaired', async () => {
      const fam = await family();
      const viewer = await family(['مريم']);
      const art = await published(fam);
      // As if the process died between deactivating the child and updating its artworks.
      await children.updateOne({ _id: fam.childIds[0] }, { $set: { status: 'inactive' } }).exec();
      const stored = await artworks.findById(art.id).lean().exec();
      expect(stored!.childActive).toBe(true);
      expect(await feedIds(viewer.kids[0])).not.toContain(art.id);
      await call('get', `/explore/artworks/${art.id}/image`, viewer.kids[0]).expect(404);
      await call('put', `/explore/artworks/${art.id}/reactions/love`, viewer.kids[0]).expect(404);
      expect((await artworks.findById(art.id).lean().exec())!.childActive).toBe(false);
      // And the reverse repair runs at reconciliation.
      await children.updateOne({ _id: fam.childIds[0] }, { $set: { status: 'active' } }).exec();
      await app.get(ArtworksService).syncChildActive();
      expect((await artworks.findById(art.id).lean().exec())!.childActive).toBe(true);
    });

    it('a reaction racing with a deactivation never survives on a hidden artwork', async () => {
      const fam = await family();
      const viewers = await family(['١', '٢', '٣', '٤'].map((n) => `زائر ${n}`));
      const art = await published(fam);
      await Promise.all([
        ...viewers.kids.map((kid) => call('put', `/explore/artworks/${art.id}/reactions/love`, kid)),
        call('post', `/artworks/${art.id}/unpublish`, fam.parent),
      ]);
      const stored = await artworks.findById(art.id).lean().exec();
      const truth = await reactions.countDocuments({ artworkId: new Types.ObjectId(art.id) }).exec();
      expect(stored!.publication.state).toBe('unpublished');
      expect(stored!.reactionTotal).toBe(truth);
    });
  });

  // ---------- reports, hides, operator ----------

  describe('reports, hiding and the operator', () => {
    it('a report hides the artwork from the reporter; one report per child; never on own artworks', async () => {
      const fam = await family();
      const viewer = await family(['أمل']);
      const art = await published(fam);
      await call('post', `/explore/artworks/${art.id}/report`, viewer.kids[0], { reason: 'nope' }).expect(400);
      const first = (
        await call('post', `/explore/artworks/${art.id}/report`, viewer.kids[0], { reason: 'personal_info' }).expect(
          200,
        )
      ).body;
      expect(first).toEqual({ created: true, hidden: true });
      const second = (
        await call('post', `/explore/artworks/${art.id}/report`, viewer.kids[0], { reason: 'scary' }).expect(200)
      ).body;
      expect(second.created).toBe(false);
      expect(await feedIds(viewer.kids[0])).not.toContain(art.id);
      await call('post', `/explore/artworks/${art.id}/report`, fam.kids[0], { reason: 'other' }).expect(403);
      // Still published for everyone else: reports are reviewed by a person, not acted on automatically.
      const other = await family(['سالم']);
      expect(await feedIds(other.kids[0])).toContain(art.id);
    });

    it('hide and unhide', async () => {
      const fam = await family();
      const viewer = await family(['جود']);
      const art = await published(fam);
      await call('post', `/explore/artworks/${art.id}/hide`, viewer.kids[0]).expect(204);
      expect(await feedIds(viewer.kids[0])).not.toContain(art.id);
      await call('delete', `/explore/artworks/${art.id}/hide`, viewer.kids[0]).expect(204);
      expect(await feedIds(viewer.kids[0])).toContain(art.id);
    });

    it('operator routes are invisible without the right key', async () => {
      await http.get(`${BASE}/operator/reports`).set('X-Forwarded-For', freshIp()).expect(404);
      await operator('get', '/reports', 'wrong-key-wrong-key-wrong-key').expect(404);
      const fam = await family();
      await call('get', '/operator/reports', fam.parent).expect(404);
    });

    it('the operator reviews reports and removes an artwork for good; editing or asking again cannot republish it', async () => {
      const fam = await family();
      const viewer = await family(['تالا']);
      const art = await published(fam, 'مشكلة');
      await call('post', `/explore/artworks/${art.id}/report`, viewer.kids[0], { reason: 'inappropriate' }).expect(200);

      const list = (await operator('get', '/reports').expect(200)).body as { artworkId: string; reports: number }[];
      const entry = list.find((r) => r.artworkId === art.id);
      expect(entry).toMatchObject({
        reports: 1,
        state: 'published',
        artistNickname: 'سلمى',
        reasons: { inappropriate: 1 },
      });
      expect(JSON.stringify(list)).not.toContain(fam.parentId);
      await operator('get', `/artworks/${art.id}/image`).expect(200);

      const removed = (await operator('post', `/artworks/${art.id}/remove`).expect(200)).body;
      expect(removed.publication).toMatchObject({ state: 'unpublished', blocked: true, unpublishedBy: 'operator' });
      const other = await family(['وعد']);
      expect(await feedIds(other.kids[0])).not.toContain(art.id);

      const blocked = await requestPublication(fam.kids[0], art.id).expect(409);
      expect(blocked.body.code).toBe('publication_blocked');
      const edited = (
        await call('patch', `/child-session/artworks/${art.id}`, fam.kids[0], { title: 'معدلة' }).expect(200)
      ).body as ArtworkBody;
      expect(edited.publication).toMatchObject({ state: 'unpublished', blocked: true });
      await requestPublication(fam.kids[0], art.id).expect(409);

      // Lifting the block: unpublished, the child may ask again.
      const restored = (await operator('post', `/artworks/${art.id}/restore`).expect(200)).body;
      expect(restored.publication).toMatchObject({ state: 'unpublished', blocked: false });
      await requestPublication(fam.kids[0], art.id).expect(200);
    });

    it('hiding an artist hides all their artworks from that child only; only the parent can lift it', async () => {
      const artist = await family(['رسّام']);
      const viewer = await family(['ليلى', 'آدم']);
      const outsider = await family(['غريب']);
      const first = await published(artist, 'أولى');
      const second = await published(artist, 'ثانية');
      const otherArt = await published(outsider, 'غيرها');

      await call('post', `/explore/artworks/${first.id}/hide-artist`, artist.kids[0]).expect(403);
      await call('post', `/explore/artworks/${first.id}/hide-artist`, viewer.kids[0]).expect(204);
      await call('post', `/explore/artworks/${second.id}/hide-artist`, viewer.kids[0]).expect(404); // already hidden

      const ids = await feedIds(viewer.kids[0], '?limit=50');
      expect(ids).not.toContain(first.id);
      expect(ids).not.toContain(second.id);
      expect(ids).toContain(otherArt.id);
      // Enforced on every route, not only the feed.
      await call('get', `/explore/artworks/${second.id}`, viewer.kids[0]).expect(404);
      await call('get', `/explore/artworks/${second.id}/thumbnail`, viewer.kids[0]).expect(404);
      await call('put', `/explore/artworks/${second.id}/reactions/love`, viewer.kids[0]).expect(404);
      await call('post', `/explore/artworks/${second.id}/report`, viewer.kids[0], { reason: 'other' }).expect(404);
      // The sibling and everyone else still see the artist.
      expect(await feedIds(viewer.kids[1], '?limit=50')).toContain(second.id);
      expect(await feedIds(outsider.kids[0], '?limit=50')).toContain(second.id);

      // A child can't read or lift blocks; another parent can't see or lift them.
      await call('get', '/blocked-artists', viewer.kids[0]).expect(403);
      expect((await call('get', '/blocked-artists', outsider.parent).expect(200)).body).toEqual([]);
      const list = (await call('get', '/blocked-artists', viewer.parent).expect(200)).body as {
        id: string;
        childId: string;
        artist: object;
      }[];
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ childId: viewer.childIds[0], artist: { nickname: 'رسّام', avatarId: 'girl-1' } });
      // Nothing that identifies the artist's family.
      expect(JSON.stringify(list)).not.toContain(artist.childIds[0]);
      expect(JSON.stringify(list)).not.toContain(artist.parentId);
      await call('delete', `/blocked-artists/${list[0].id}`, outsider.parent).expect(404);
      await call('delete', `/blocked-artists/${list[0].id}`, viewer.kids[0]).expect(403);

      await call('delete', `/blocked-artists/${list[0].id}`, viewer.parent).expect(204);
      await call('delete', `/blocked-artists/${list[0].id}`, viewer.parent).expect(404);
      expect(await feedIds(viewer.kids[0], '?limit=50')).toContain(second.id);
      await call('get', `/explore/artworks/${second.id}`, viewer.kids[0]).expect(200);
    });

    it('reporting an artist: one report per child, hides the artist, shares the daily limit, reaches the operator', async () => {
      const artist = await family(['فنانة']);
      const viewer = await family(['مريم']);
      const art = await published(artist, 'لوحة');
      const later = await published(artist, 'لوحة أخرى');

      await call('post', `/explore/artworks/${art.id}/report-artist`, viewer.kids[0], { reason: 'nope' }).expect(400);
      await call('post', `/explore/artworks/${art.id}/report-artist`, artist.kids[0], { reason: 'other' }).expect(403);
      const first = (
        await call('post', `/explore/artworks/${art.id}/report-artist`, viewer.kids[0], { reason: 'scary' }).expect(200)
      ).body;
      expect(first).toEqual({ created: true, hidden: true });
      const ids = await feedIds(viewer.kids[0], '?limit=50');
      expect(ids).not.toContain(art.id);
      expect(ids).not.toContain(later.id);
      // Hidden now, so a second report from this child can't reach it.
      await call('post', `/explore/artworks/${later.id}/report-artist`, viewer.kids[0], { reason: 'other' }).expect(
        404,
      );
      // Not acted on automatically: still shared with everyone else.
      const other = await family(['زياد']);
      expect(await feedIds(other.kids[0], '?limit=50')).toContain(art.id);

      const list = (await operator('get', '/reports/artists').expect(200)).body as {
        artistNickname: string;
        reports: number;
        reasons: object;
        reportedFromArtworkIds: string[];
        sharedArtworkIds: string[];
      }[];
      const entry = list.find((r) => r.reportedFromArtworkIds.includes(art.id));
      expect(entry).toMatchObject({ artistNickname: 'فنانة', reports: 1, reasons: { scary: 1 } });
      expect(entry!.sharedArtworkIds).toEqual(expect.arrayContaining([art.id, later.id]));
      expect(JSON.stringify(list)).not.toContain(artist.childIds[0]);
      expect(JSON.stringify(list)).not.toContain(artist.parentId);
      await operator('get', '/reports/artists', 'wrong-key-wrong-key-wrong-key').expect(404);
      // The existing removal works on the artist's artworks.
      await operator('post', `/artworks/${later.id}/remove`).expect(200);
      expect(await feedIds(other.kids[0], '?limit=50')).not.toContain(later.id);

      // Artwork and artist reports share one daily allowance.
      const busy = await family(['كثير']);
      await reports.insertMany(
        Array.from({ length: 9 }, () => ({
          artworkId: new Types.ObjectId(),
          reporterChildId: new Types.ObjectId(busy.childIds[0]),
          reporterParentId: new Types.ObjectId(busy.parentId),
          reason: 'other',
        })),
      );
      await call('post', `/explore/artworks/${art.id}/report-artist`, busy.kids[0], { reason: 'other' }).expect(200);
      const more = await published(other, 'زيادة');
      const limited = await call('post', `/explore/artworks/${more.id}/report`, busy.kids[0], {
        reason: 'other',
      }).expect(429);
      expect(limited.body.code).toBe('report_rate_limited');
    });

    it('deleting a child removes the artist blocks and artist reports by or about them', async () => {
      const artist = await family(['يمحى']);
      const viewer = await family(['باقي']);
      const art = await published(artist);
      await call('post', `/explore/artworks/${art.id}/report-artist`, viewer.kids[0], { reason: 'other' }).expect(200);
      expect((await call('get', '/blocked-artists', viewer.parent).expect(200)).body).toHaveLength(1);
      await call('delete', `/children/${artist.childIds[0]}`, artist.parent).expect(204);
      expect((await call('get', '/blocked-artists', viewer.parent).expect(200)).body).toEqual([]);
      const reported = (await operator('get', '/reports/artists').expect(200)).body as {
        reportedFromArtworkIds: string[];
      }[];
      expect(reported.some((r) => r.reportedFromArtworkIds.includes(art.id))).toBe(false);
    });

    it('a pending artwork removed by the operator cannot be approved by a stale decision', async () => {
      const fam = await family();
      const art = await uploadArt(fam.kids[0]);
      const pending = (await requestPublication(fam.kids[0], art.id).expect(200)).body as ArtworkBody;
      await operator('post', `/artworks/${art.id}/remove`).expect(200);
      const res = await approve(fam.parent, pending).expect(409);
      expect(res.body.code).toBe('publication_blocked');
    });
  });

  // ---------- legal documents (Google Play UGC policy: accept the Terms before sharing) ----------

  describe('terms acceptance', () => {
    /** An account from before the legal documents existed (no consent fields at all). */
    async function legacyFamily() {
      const fam = await family();
      await users
        .updateOne({ email: fam.email }, { $unset: { termsVersion: 1, termsAcceptedAt: 1, adultConfirmedAt: 1 } })
        .exec();
      return fam;
    }
    const acceptTerms = (token: string, body: object) => call('post', '/auth/terms', token, body);

    it('registration records the accepted version and the adult confirmation, never the birth year', async () => {
      const { email, accessToken } = await register();
      const stored = await users.findOne({ email }).lean().exec();
      expect(stored?.termsVersion).toBe(TERMS_VERSION);
      expect(stored?.termsAcceptedAt).toBeInstanceOf(Date);
      expect(stored?.adultConfirmedAt).toBeInstanceOf(Date);
      expect(JSON.stringify(stored)).not.toMatch(/birthYear|1985/);
      const me = await call('get', '/auth/me', accessToken).expect(200);
      expect(me.body).toMatchObject({ termsAccepted: true, adultConfirmed: true });
    });

    it('older accounts can not share until the parent accepts the current terms', async () => {
      const fam = await legacyFamily();
      const me = await call('get', '/auth/me', fam.parent).expect(200);
      expect(me.body).toMatchObject({ termsAccepted: false, adultConfirmed: false });

      // Private drawing still works; asking to publish and approving do not.
      const art = await uploadArt(fam.kids[0]);
      const asked = await requestPublication(fam.kids[0], art.id).expect(403);
      expect(asked.body.code).toBe('terms_acceptance_required');
      await artworks
        .updateOne({ _id: art.id }, { $set: { 'publication.state': 'pending' }, $inc: { 'publication.revision': 1 } })
        .exec();
      const pending = (await call('get', `/artworks/${art.id}`, fam.parent).expect(200)).body as ArtworkBody;
      const approved = await approve(fam.parent, pending).expect(403);
      expect(approved.body.code).toBe('terms_acceptance_required');
      expect((await artworks.findById(art.id).lean().exec())?.publication.state).toBe('pending');

      // Acceptance: the current version, plus the neutral age gate the first time.
      expect((await acceptTerms(fam.parent, { termsVersion: TERMS_VERSION }).expect(400)).body.code).toBe(
        'birth_year_required',
      );
      const minorYear = new Date().getUTCFullYear() - 15;
      const minor = await acceptTerms(fam.parent, { termsVersion: TERMS_VERSION, birthYear: minorYear }).expect(403);
      expect(minor.body.code).toBe('adult_required');
      const outdated = await acceptTerms(fam.parent, { termsVersion: '2000-01-01', birthYear: 1980 }).expect(400);
      expect(outdated.body.code).toBe('terms_outdated');
      await acceptTerms(fam.parent, { termsVersion: TERMS_VERSION, birthYear: 1980, extra: 1 }).expect(400);
      expect((await users.findOne({ email: fam.email }).lean().exec())?.termsVersion ?? null).toBeNull();

      const accepted = await acceptTerms(fam.parent, { termsVersion: TERMS_VERSION, birthYear: 1980 }).expect(200);
      expect(accepted.body).toMatchObject({ termsAccepted: true, adultConfirmed: true });
      expect(JSON.stringify(await users.findOne({ email: fam.email }).lean().exec())).not.toContain('1980');

      // Sharing works again.
      const done = (await approve(fam.parent, pending).expect(200)).body as ArtworkBody;
      expect(done.publication.state).toBe('published');
      const other = await uploadArt(fam.kids[0], 'قمر');
      await requestPublication(fam.kids[0], other.id).expect(200);
    });

    it('a new version needs a new acceptance but no second age gate', async () => {
      const fam = await family();
      await users.updateOne({ email: fam.email }, { $set: { termsVersion: '2026-01-01' } }).exec();
      const art = await uploadArt(fam.kids[0]);
      await requestPublication(fam.kids[0], art.id).expect(403);
      await acceptTerms(fam.parent, { termsVersion: TERMS_VERSION }).expect(200);
      await requestPublication(fam.kids[0], art.id).expect(200);
    });

    it('needs the parent area unlocked and a parent token (not a child one)', async () => {
      const fam = await legacyFamily();
      await acceptTerms(fam.kids[0], { termsVersion: TERMS_VERSION, birthYear: 1980 }).expect(403);
      await call('post', '/auth/lock', fam.parent).expect(204);
      const locked = await acceptTerms(fam.parent, { termsVersion: TERMS_VERSION, birthYear: 1980 }).expect(401);
      expect(locked.body.code).toBe('parent_locked');
      await acceptTerms('', { termsVersion: TERMS_VERSION, birthYear: 1980 }).expect(401);
      expect((await users.findOne({ email: fam.email }).lean().exec())?.termsVersion ?? null).toBeNull();
    });
  });
});
