import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';

import { getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import sharp from 'sharp';
import request from 'supertest';

import { AccountDeletionService } from '../src/account/account-deletion.service';
import { MailService } from '../src/account/mail.service';
import { PasswordReset } from '../src/account/password-reset.schema';
import { Artwork, ArtworkHide, ArtworkReaction, ArtworkReport } from '../src/artworks/artwork.schema';
import { Session } from '../src/auth/schemas/session.schema';
import { Child } from '../src/children/child.schema';
import { User } from '../src/users/user.schema';

import { createTestApp, TEST_CONSENT } from './create-test-app';

const BASE = '/creativity-api/v1';
const PASSWORD = 'correct horse battery';
const NEW_PASSWORD = 'a brand new password';
const OPERATOR_KEY = 'test-operator-key-0123456789-abcdefghij';
const NOTICE = { acknowledgedNotice: true, noticeVersion: 1 };

let ipCounter = 1;
const freshIp = () => `10.9.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
let emailCounter = 1;
const freshEmail = () => `account-parent${emailCounter++}@example.com`;

describe('Account deletion and password recovery (e2e)', () => {
  let mongo: MongoMemoryServer;
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let users: Model<User>;
  let children: Model<Child>;
  let artworks: Model<Artwork>;
  let reactions: Model<ArtworkReaction>;
  let reports: Model<ArtworkReport>;
  let hides: Model<ArtworkHide>;
  let sessions: Model<Session>;
  let resets: Model<PasswordReset>;
  let mail: MailService;
  let storageRoot: string;
  let jpeg: Buffer;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    app = await createTestApp({
      NODE_ENV: 'test',
      MONGODB_URI: mongo.getUri(),
      API_BASE_PATH: '/creativity-api',
      CORS_ORIGINS: 'https://localhost',
      THROTTLE_LIMIT: '5000',
      OPERATOR_KEY_HASH: createHash('sha256').update(OPERATOR_KEY).digest('hex'),
    });
    http = request(app.getHttpServer());
    users = app.get(getModelToken(User.name));
    children = app.get(getModelToken(Child.name));
    artworks = app.get(getModelToken(Artwork.name));
    reactions = app.get(getModelToken(ArtworkReaction.name));
    reports = app.get(getModelToken(ArtworkReport.name));
    hides = app.get(getModelToken(ArtworkHide.name));
    sessions = app.get(getModelToken(Session.name));
    resets = app.get(getModelToken(PasswordReset.name));
    mail = app.get(MailService);
    storageRoot = process.env.ARTWORK_STORAGE_PATH!;
    jpeg = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#3a7ae0' } })
      .jpeg()
      .toBuffer();
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  // ---------- helpers ----------

  type Method = 'get' | 'post' | 'put' | 'delete';
  const call = (method: Method, url: string, token?: string, body?: object, ip = freshIp()) => {
    let req = http[method](`${BASE}${url}`).set('X-Forwarded-For', ip);
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  /** A browser form post (application/x-www-form-urlencoded). */
  const form = (url: string, fields: Record<string, string>, ip = freshIp()) =>
    http.post(`${BASE}${url}`).set('X-Forwarded-For', ip).type('form').send(fields);

  async function login(email: string, password = PASSWORD) {
    const res = await call('post', '/auth/login', undefined, { email, password });
    expect(res.status).toBe(200);
    return res.body as { accessToken: string; refreshToken: string; user: { id: string } };
  }

  async function uploadArt(kid: string, title: string) {
    const res = await http
      .post(`${BASE}/child-session/artworks`)
      .set('X-Forwarded-For', freshIp())
      .set('Authorization', `Bearer ${kid}`)
      .field('title', title)
      .field('category', 'drawing')
      .field('clientUploadId', crypto.randomUUID())
      .attach('image', jpeg, { filename: 'a.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(201);
    return res.body as { id: string; publication: { revision: number; contentVersion: number } };
  }

  /** A family with published artworks: parent session (parent mode) + one child-mode token per child. */
  async function family(names = ['سلمى']) {
    const email = freshEmail();
    const registered = await call('post', '/auth/register', undefined, {
      name: 'ولي أمر',
      email,
      password: PASSWORD,
      ...TEST_CONSENT,
    });
    expect(registered.status).toBe(201);
    const parentId = registered.body.user.id as string;
    const kids: string[] = [];
    const childIds: string[] = [];
    const published: string[] = [];
    for (const name of names) {
      const child = await call('post', '/children', registered.body.accessToken, {
        displayName: name,
        dateOfBirth: '2017-05-02',
        avatarId: 'girl-1',
      });
      expect(child.status).toBe(201);
      childIds.push(child.body.id);
      const kid = (await call('post', `/children/${child.body.id}/session`, (await login(email)).accessToken)).body
        .accessToken as string;
      kids.push(kid);
      const art = await uploadArt(kid, `رسمة ${name}`);
      const pending = (await call('post', `/child-session/artworks/${art.id}/publication-request`, kid)).body;
      const parent = (await login(email)).accessToken;
      const done = await call('post', `/artworks/${art.id}/approve`, parent, {
        revision: pending.publication.revision,
        contentVersion: pending.publication.contentVersion,
        ...NOTICE,
      });
      expect(done.status).toBe(200);
      published.push(art.id);
    }
    const session = await login(email);
    return { email, parentId, childIds, kids, published, parent: session.accessToken, refresh: session.refreshToken };
  }

  const totalReactions = (art: { reactions?: object } | null) =>
    Object.values(art?.reactions ?? {}).reduce((sum: number, n) => sum + Number(n ?? 0), 0);
  const lastMail = (to: string) => [...mail.outbox].reverse().find((m) => m.to === to);
  const codeFrom = (to: string) => /:\s*(\d{8})/.exec(lastMail(to)?.text ?? '')?.[1] ?? '';

  async function everythingOf(fam: { parentId: string; childIds: string[]; published: string[] }) {
    return {
      users: await users.countDocuments({ _id: fam.parentId }).exec(),
      children: await children.countDocuments({ parentId: fam.parentId }).exec(),
      artworks: await artworks.countDocuments({ parentId: fam.parentId }).exec(),
      sessions: await sessions.countDocuments({ userId: fam.parentId }).exec(),
      reactionsGiven: await reactions.countDocuments({ childId: { $in: fam.childIds } }).exec(),
      reactionsReceived: await reactions.countDocuments({ artworkId: { $in: fam.published } }).exec(),
      reportsGiven: await reports.countDocuments({ reporterChildId: { $in: fam.childIds } }).exec(),
      reportsReceived: await reports.countDocuments({ artworkId: { $in: fam.published } }).exec(),
      hides: await hides.countDocuments({ childId: { $in: fam.childIds } }).exec(),
      resets: await resets.countDocuments({ userId: fam.parentId }).exec(),
      files: existsSync(path.join(storageRoot, fam.parentId)),
    };
  }
  const NOTHING = {
    users: 0,
    children: 0,
    artworks: 0,
    sessions: 0,
    reactionsGiven: 0,
    reactionsReceived: 0,
    reportsGiven: 0,
    reportsReceived: 0,
    hides: 0,
    resets: 0,
    files: false,
  };

  // ---------- deletion in the app ----------

  describe('deleting the account in the app', () => {
    it('deletes the account and everything in it; other families keep theirs', async () => {
      const doomed = await family(['سلمى', 'يوسف']);
      const other = await family(['مريم']);
      // Interactions both ways.
      const [mine] = doomed.published;
      const [theirs] = other.published;
      await call('put', `/explore/artworks/${theirs}/reactions/love`, doomed.kids[0]).expect(200);
      await call('put', `/explore/artworks/${theirs}/reactions/star`, doomed.kids[1]).expect(200);
      await call('post', `/explore/artworks/${theirs}/report`, doomed.kids[1], { reason: 'other' }).expect(200);
      await call('put', `/explore/artworks/${mine}/reactions/wow`, other.kids[0]).expect(200);
      await call('post', `/explore/artworks/${mine}/report`, other.kids[0], { reason: 'scary' }).expect(200);
      await resets.create({ userId: doomed.parentId, codeHash: 'x', expiresAt: new Date(Date.now() + 60_000) });
      expect(totalReactions(await artworks.findById(theirs).lean().exec())).toBe(2);
      expect(await everythingOf(doomed)).toMatchObject({ users: 1, children: 2, artworks: 2, files: true });

      // Wrong password, child token, locked parent area: nothing happens.
      expect((await call('post', '/account/delete', doomed.parent, { password: 'wrong password' })).status).toBe(401);
      expect((await call('post', '/account/delete', doomed.kids[0], { password: PASSWORD })).status).toBe(403);
      const locked = await login(doomed.email);
      await call('post', '/auth/lock', locked.accessToken).expect(204);
      const refused = await call('post', '/account/delete', locked.accessToken, { password: PASSWORD });
      expect(refused.status).toBe(401);
      expect(refused.body.code).toBe('parent_locked');
      expect((await everythingOf(doomed)).users).toBe(1);

      await call('post', '/account/delete', doomed.parent, { password: PASSWORD }).expect(204);

      expect(await everythingOf(doomed)).toEqual(NOTHING);
      // The other family's artwork: its counts no longer include the deleted children.
      const after = await artworks.findById(theirs).lean().exec();
      expect(totalReactions(after)).toBe(0);
      expect(await everythingOf(other)).toMatchObject({ users: 1, children: 1, artworks: 1, files: true });
      expect(
        (await call('get', '/explore/artworks', other.kids[0])).body.items.map((i: { id: string }) => i.id),
      ).not.toContain(mine);
      // Every token is dead, the email can sign up again, a confirmation email was sent.
      expect((await call('post', '/auth/refresh', undefined, { refreshToken: doomed.refresh })).status).toBe(401);
      expect((await call('get', '/auth/me', doomed.parent)).status).toBe(401);
      expect((await call('post', '/auth/login', undefined, { email: doomed.email, password: PASSWORD })).status).toBe(
        401,
      );
      expect(lastMail(doomed.email)?.subject).toContain('حذف الحساب');
      expect(lastMail(doomed.email)?.text).not.toContain(PASSWORD);
      await call('post', '/auth/register', undefined, {
        name: 'ولي أمر',
        email: doomed.email,
        password: PASSWORD,
        ...TEST_CONSENT,
      }).expect(201);
    });

    it('an interrupted deletion can not sign in and is finished later', async () => {
      const fam = await family(['ليلى']);
      // Crash right after the first step, and after a child record was deleted but not its artworks.
      await users.updateOne(
        { _id: fam.parentId },
        { $set: { deletionRequestedAt: new Date(Date.now() - 10 * 60_000) } },
      );
      await children.deleteMany({ parentId: fam.parentId });
      expect((await call('post', '/auth/login', undefined, { email: fam.email, password: PASSWORD })).status).toBe(401);
      const web = await form('/web/account/delete', { email: fam.email, password: PASSWORD, confirm: 'yes' });
      expect(web.status).toBe(401);

      expect(await app.get(AccountDeletionService).finishPending()).toBeGreaterThanOrEqual(1);
      expect(await everythingOf(fam)).toEqual(NOTHING);
    });

    it('the operator can delete an account by email (requests received by email)', async () => {
      const fam = await family(['آدم']);
      const op = (body: object, key = OPERATOR_KEY) =>
        http
          .post(`${BASE}/operator/accounts/delete`)
          .set('X-Forwarded-For', freshIp())
          .set('X-Operator-Key', key)
          .send(body);
      expect((await op({ email: fam.email }, 'wrong-key')).status).toBe(404);
      expect((await op({ email: 'nobody@example.com' })).body).toEqual({ deleted: false });
      expect((await op({ email: fam.email.toUpperCase() })).body).toEqual({ deleted: true });
      expect(await everythingOf(fam)).toEqual(NOTHING);
    });
  });

  // ---------- deletion on the web ----------

  describe('account deletion web page', () => {
    it('is a plain HTML form without scripts', async () => {
      const page = await http.get(`${BASE}/web/account/delete`).expect(200);
      expect(page.headers['content-type']).toContain('text/html');
      expect(page.headers['cache-control']).toBe('no-store');
      expect(page.headers['content-security-policy']).toContain("default-src 'none'");
      expect(page.text).toContain('حذف الحساب');
      expect(page.text).toContain('<form method="post" action="delete"');
      expect(page.text).not.toMatch(/<script/i);
    });

    it('needs the confirmation, the right password, and gives one answer for unknown emails', async () => {
      const fam = await family();
      const noConfirm = await form('/web/account/delete', { email: fam.email, password: PASSWORD });
      expect(noConfirm.status).toBe(400);
      expect(noConfirm.text).toContain('أكّد أنك تفهم');
      const wrong = await form('/web/account/delete', { email: fam.email, password: 'wrong password', confirm: 'yes' });
      const unknown = await form('/web/account/delete', {
        email: 'nobody@example.com',
        password: 'wrong password',
        confirm: 'yes',
      });
      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      const message = (html: string) => /<p class="msg[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1];
      expect(message(wrong.text)).toBe(message(unknown.text));
      // Typed values are escaped when the form comes back.
      const xss = await form('/web/account/delete', {
        email: '"><script>x</script>@a.co',
        password: 'x',
        confirm: 'yes',
      });
      expect(xss.text).not.toContain('<script>x');
      expect((await everythingOf(fam)).users).toBe(1);

      const done = await form('/web/account/delete', {
        email: ` ${fam.email.toUpperCase()} `,
        password: PASSWORD,
        confirm: 'yes',
      });
      expect(done.status).toBe(200);
      expect(done.text).toContain('تم حذف الحساب');
      expect(await everythingOf(fam)).toEqual(NOTHING);
    });

    it('is throttled per client address', async () => {
      const ip = '10.9.250.250';
      for (let i = 0; i < 5; i++) {
        await form('/web/account/delete', { email: 'nobody@example.com', password: 'x', confirm: 'yes' }, ip);
      }
      const limited = await form(
        '/web/account/delete',
        { email: 'nobody@example.com', password: 'x', confirm: 'yes' },
        ip,
      );
      expect(limited.status).toBe(429);
      expect(limited.headers['content-type']).toContain('text/html');
      expect(limited.text).toContain('محاولات كثيرة');
    });
  });

  // ---------- password recovery ----------

  describe('password recovery', () => {
    it('sends a code only to registered emails, with the same answer either way', async () => {
      const fam = await family();
      const before = mail.outbox.length;
      expect((await call('post', '/auth/password/forgot', undefined, { email: 'nobody@example.com' })).status).toBe(
        202,
      );
      expect(mail.outbox.length).toBe(before);
      const res = await call('post', '/auth/password/forgot', undefined, { email: ` ${fam.email.toUpperCase()} ` });
      expect(res.status).toBe(202);
      expect(res.body).toEqual({});
      await new Promise((resolve) => setTimeout(resolve, 50));
      const code = codeFrom(fam.email);
      expect(code).toMatch(/^\d{8}$/);
      // Only a keyed hash is stored.
      const stored = await resets.find({ userId: fam.parentId }).lean().exec();
      expect(stored).toHaveLength(1);
      expect(JSON.stringify(stored)).not.toContain(code);
    });

    it('a correct code sets the new password once and signs every device out', async () => {
      const fam = await family();
      await call('post', '/auth/password/forgot', undefined, { email: fam.email }).expect(202);
      await new Promise((resolve) => setTimeout(resolve, 50));
      const code = codeFrom(fam.email);
      const wrongCode = code === '00000000' ? '11111111' : '00000000';
      const wrong = await call('post', '/auth/password/reset', undefined, {
        email: fam.email,
        code: wrongCode,
        newPassword: NEW_PASSWORD,
      });
      expect(wrong.status).toBe(400);
      expect(wrong.body.code).toBe('invalid_reset_code');
      await call('post', '/auth/password/reset', undefined, { email: fam.email, code, newPassword: 'short' }).expect(
        400,
      );

      // Arabic-Indic digits and spaces are accepted.
      const arabic = code.replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)));
      await call('post', '/auth/password/reset', undefined, {
        email: fam.email,
        code: `${arabic.slice(0, 4)} ${arabic.slice(4)}`,
        newPassword: NEW_PASSWORD,
      }).expect(204);

      expect((await call('post', '/auth/refresh', undefined, { refreshToken: fam.refresh })).status).toBe(401);
      expect((await call('get', '/auth/me', fam.parent)).status).toBe(401);
      expect((await call('post', '/auth/login', undefined, { email: fam.email, password: PASSWORD })).status).toBe(401);
      await login(fam.email, NEW_PASSWORD);
      // Used once.
      await call('post', '/auth/password/reset', undefined, {
        email: fam.email,
        code,
        newPassword: 'another password 2',
      }).expect(400);
      expect(await resets.countDocuments({ userId: fam.parentId }).exec()).toBe(0);
      expect(lastMail(fam.email)?.subject).toContain('تم تغيير كلمة المرور');
    });

    it('a code stops working after 5 wrong tries, when a newer one is sent, or when it expires', async () => {
      const fam = await family();
      const ask = async () => {
        await call('post', '/auth/password/forgot', undefined, { email: fam.email }).expect(202);
        await new Promise((resolve) => setTimeout(resolve, 50));
        return codeFrom(fam.email);
      };
      const reset = (code: string) =>
        call('post', '/auth/password/reset', undefined, { email: fam.email, code, newPassword: NEW_PASSWORD });

      const first = await ask();
      for (let i = 0; i < 5; i++) await reset(first === '99999999' ? '88888888' : '99999999').expect(400);
      await reset(first).expect(400);

      const second = await ask();
      const third = await ask();
      if (second !== third) await reset(second).expect(400);
      await resets.updateMany({ userId: fam.parentId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
      await reset(third).expect(400);
      await login(fam.email);
    });

    it('limits codes per account and hour (no email flooding)', async () => {
      const fam = await family();
      const sent = () => mail.outbox.filter((m) => m.to === fam.email && m.subject.includes('رمز')).length;
      for (let i = 0; i < 5; i++)
        await call('post', '/auth/password/forgot', undefined, { email: fam.email }).expect(202);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(sent()).toBe(3);
    });

    it('works on the web pages too', async () => {
      const fam = await family();
      const page = await http.get(`${BASE}/web/password/forgot`).expect(200);
      expect(page.text).not.toMatch(/<script/i);
      const asked = await form('/web/password/forgot', { email: fam.email });
      expect(asked.status).toBe(200);
      expect(asked.text).toContain('action="reset"');
      await new Promise((resolve) => setTimeout(resolve, 50));
      const code = codeFrom(fam.email);
      const bad = await form('/web/password/reset', { email: fam.email, code: '1234', newPassword: NEW_PASSWORD });
      expect(bad.status).toBe(400);
      expect(bad.text).toContain('الرمز غير صحيح');
      const done = await form('/web/password/reset', { email: fam.email, code, newPassword: NEW_PASSWORD });
      expect(done.status).toBe(200);
      expect(done.text).toContain('تم تغيير كلمة المرور');
      await login(fam.email, NEW_PASSWORD);
    });
  });
});
