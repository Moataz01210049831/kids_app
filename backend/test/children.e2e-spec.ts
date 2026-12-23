import { getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { JwtService } from '@nestjs/jwt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Types, type Model } from 'mongoose';
import request from 'supertest';

import { Session } from '../src/auth/schemas/session.schema';
import { SessionsService } from '../src/auth/sessions.service';
import { Child } from '../src/children/child.schema';
import { User } from '../src/users/user.schema';

import { createTestApp, TEST_CONSENT, TEST_DB_NAME } from './create-test-app';

const BASE = '/creativity-api/v1';
const PASSWORD = 'correct horse battery';
const MAX_CHILDREN = 5;
const DOB = '2018-03-14';

let ipCounter = 1;
const freshIp = () => `10.1.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
let emailCounter = 1;
const freshEmail = () => `kids-parent${emailCounter++}@example.com`;

interface ParentTokens {
  accessToken: string;
  refreshToken: string;
  user: { id: string; name: string };
  locked: boolean;
}
interface ChildTokens {
  accessToken: string;
  refreshToken: string;
  mode: 'child';
  child: { id: string; displayName: string; age: number };
}

describe('Children and child sessions (e2e)', () => {
  let mongo: MongoMemoryServer;
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let sessions: Model<Session>;
  let children: Model<Child>;
  let users: Model<User>;
  let jwt: JwtService;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    app = await createTestApp({
      NODE_ENV: 'test',
      MONGODB_URI: mongo.getUri(),
      API_BASE_PATH: '/creativity-api',
      CORS_ORIGINS: 'https://localhost',
      THROTTLE_LIMIT: '1000',
      MAX_CHILDREN_PER_PARENT: String(MAX_CHILDREN),
    });
    http = request(app.getHttpServer());
    sessions = app.get(getModelToken(Session.name));
    children = app.get(getModelToken(Child.name));
    users = app.get(getModelToken(User.name));
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  // ---------- helpers ----------

  type Method = 'get' | 'post' | 'patch' | 'delete';
  const call = (method: Method, path: string, token?: string, body?: object) => {
    let req = http[method](`${BASE}${path}`).set('X-Forwarded-For', freshIp());
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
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

  async function createChild(token: string, overrides: Record<string, unknown> = {}) {
    const res = await call('post', '/children', token, {
      displayName: 'سلمى',
      dateOfBirth: DOB,
      avatarId: 'girl-1',
      interests: ['drawing'],
      ...overrides,
    });
    expect(res.status).toBe(201);
    return res.body as { id: string; dateOfBirth: string; age: number; status: string };
  }

  async function enter(parentToken: string, childId: string): Promise<ChildTokens> {
    const res = await call('post', `/children/${childId}/session`, parentToken);
    expect(res.status).toBe(200);
    return res.body;
  }

  /** A parent with one child, in child mode. */
  async function familyInChildMode() {
    const parent = await register();
    const child = await createChild(parent.accessToken);
    const kid = await enter(parent.accessToken, child.id);
    return { parent, child, kid };
  }

  const sessionOf = (refreshToken: string) => sessions.findById(refreshToken.split('.')[0]).lean().exec();

  async function lockParentArea(refreshToken: string) {
    await sessions.updateOne(
      { _id: refreshToken.split('.')[0] },
      { $set: { parentActiveAt: new Date(Date.now() - 10 * 60_000) } },
    );
  }

  it('uses the separate test database', () => {
    expect(children.db.name).toBe(TEST_DB_NAME);
  });

  // ---------- profiles ----------

  describe('child profiles', () => {
    it('creates a profile; the parent sees the date of birth and the computed age', async () => {
      const parent = await register();
      const child = await createChild(parent.accessToken);
      expect(child).toMatchObject({ displayName: 'سلمى', dateOfBirth: DOB, avatarId: 'girl-1', status: 'active' });
      expect(child.age).toBeGreaterThanOrEqual(8);

      const stored = await children.findById(child.id).select('+dateOfBirth').lean();
      expect(stored?.dateOfBirth).toBe(DOB);
      expect(stored).not.toHaveProperty('age');
      expect(stored?.parentId.toHexString()).toBe(parent.user.id);
    });

    it.each([
      ['an impossible date', { dateOfBirth: '2019-02-30' }],
      ['a month 13', { dateOfBirth: '2019-13-01' }],
      ['a wrong format', { dateOfBirth: '14/03/2018' }],
      ['a timestamp', { dateOfBirth: '2018-03-14T00:00:00Z' }],
      ['a future date', { dateOfBirth: `${new Date().getUTCFullYear() + 1}-01-01` }],
      ['an unknown avatar', { avatarId: 'dragon' }],
      ['an unknown interest', { interests: ['hacking'] }],
      ['a one-letter name', { displayName: 'س' }],
      ['a too long name', { displayName: 'س'.repeat(21) }],
      ['a bidi override in the name', { displayName: 'سلمى‮abc' }],
      ['an unknown field', { status: 'inactive' }],
      ['a parentId field', { parentId: new Types.ObjectId().toHexString() }],
    ])('rejects %s', async (_, overrides) => {
      const parent = await register();
      const res = await call('post', '/children', parent.accessToken, {
        displayName: 'سلمى',
        dateOfBirth: DOB,
        avatarId: 'girl-1',
        ...overrides,
      });
      expect(res.status).toBe(400);
    });

    it('lists, reads, updates, deactivates, activates and deletes', async () => {
      const parent = await register();
      const a = await createChild(parent.accessToken, { displayName: 'أدهم', avatarId: 'boy' });
      const b = await createChild(parent.accessToken);

      const list = await call('get', '/children', parent.accessToken).expect(200);
      expect(list.body.items.map((c: { id: string }) => c.id)).toEqual([a.id, b.id]);

      await call('get', `/children/${a.id}`, parent.accessToken).expect(200);
      const updated = await call('patch', `/children/${a.id}`, parent.accessToken, {
        displayName: '  أدهم   علي ',
        dateOfBirth: '2016-01-01',
      }).expect(200);
      expect(updated.body).toMatchObject({ displayName: 'أدهم علي', dateOfBirth: '2016-01-01' });

      const off = await call('post', `/children/${a.id}/deactivate`, parent.accessToken).expect(200);
      expect(off.body.status).toBe('inactive');
      const profiles = await call('get', '/children/profiles', parent.accessToken).expect(200);
      expect(profiles.body.items.map((c: { id: string }) => c.id)).toEqual([b.id]);
      await call('post', `/children/${a.id}/activate`, parent.accessToken).expect(200);

      await call('delete', `/children/${a.id}`, parent.accessToken).expect(204);
      await call('get', `/children/${a.id}`, parent.accessToken).expect(404);
    });

    it("hides other parents' children (404, never 403) on every route", async () => {
      const owner = await register();
      const other = await register();
      const child = await createChild(owner.accessToken);

      for (const [method, path] of [
        ['get', `/children/${child.id}`],
        ['patch', `/children/${child.id}`],
        ['post', `/children/${child.id}/deactivate`],
        ['post', `/children/${child.id}/activate`],
        ['delete', `/children/${child.id}`],
        ['post', `/children/${child.id}/session`],
      ] as const) {
        const res = await call(
          method,
          path,
          other.accessToken,
          method === 'patch' ? { displayName: 'سرقة' } : undefined,
        );
        expect({ path, method, status: res.status, code: res.body.code }).toEqual({
          path,
          method,
          status: 404,
          code: 'child_not_found',
        });
      }
      const list = await call('get', '/children', other.accessToken).expect(200);
      expect(list.body.items).toEqual([]);
      expect(await children.exists({ _id: child.id, status: 'active' })).not.toBeNull();
      await call('get', '/children/not-an-id', owner.accessToken).expect(404);
    });

    it('the profile picker includes the age but never the date of birth', async () => {
      const parent = await register();
      await createChild(parent.accessToken);
      const res = await call('get', '/children/profiles', parent.accessToken).expect(200);
      expect(Object.keys(res.body.items[0]).sort()).toEqual(['age', 'avatarId', 'displayName', 'id']);
      expect(JSON.stringify(res.body)).not.toContain(DOB);
    });

    it('concurrent creation cannot pass the configured profile limit', async () => {
      const parent = await register();
      await createChild(parent.accessToken);
      await createChild(parent.accessToken);
      const results = await Promise.all(
        Array.from({ length: 8 }, () =>
          call('post', '/children', parent.accessToken, { displayName: 'طفل', dateOfBirth: DOB, avatarId: 'cat' }),
        ),
      );
      const created = results.filter((r) => r.status === 201).length;
      const refused = results.filter((r) => r.status === 409 && r.body.code === 'children_limit_reached').length;
      expect(created).toBe(MAX_CHILDREN - 2);
      expect(refused).toBe(8 - created);
      expect(await children.countDocuments({ parentId: parent.user.id })).toBe(MAX_CHILDREN);

      // Deleting frees a slot.
      const first = (await call('get', '/children', parent.accessToken)).body.items[0];
      await call('delete', `/children/${first.id}`, parent.accessToken).expect(204);
      await createChild(parent.accessToken);
      const user = await users.findById(parent.user.id).select('+childrenCount').lean();
      expect(user?.childrenCount).toBe(MAX_CHILDREN);
    });
  });

  // ---------- entering child mode ----------

  describe('entering child mode', () => {
    it('returns restricted child tokens with the age but no date of birth', async () => {
      const { kid } = await familyInChildMode();
      expect(kid.mode).toBe('child');
      expect(kid.child).toMatchObject({ displayName: 'سلمى' });
      expect(JSON.stringify(kid)).not.toContain(DOB);
      expect(kid).not.toHaveProperty('user');
    });

    it('old parent access tokens fail immediately after entering child mode', async () => {
      const { parent } = await familyInChildMode();
      const me = await call('get', '/auth/me', parent.accessToken);
      expect(me.status).toBe(401);
      expect(me.body.code).toBe('session_mode_changed');
      await call('get', '/children', parent.accessToken).expect(401);
      await call('post', '/auth/logout-all', parent.accessToken).expect(401);
    });

    it('old parent refresh tokens cannot restore parent privileges (and do not end the child session)', async () => {
      const { parent, kid } = await familyInChildMode();
      const res = await call('post', '/auth/refresh', undefined, { refreshToken: parent.refreshToken });
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('invalid_refresh_token');
      await call('get', '/child-session/me', kid.accessToken).expect(200);
    });

    it('child tokens cannot access any parent endpoint', async () => {
      const { child, kid } = await familyInChildMode();
      for (const [method, path] of [
        ['get', '/children'],
        ['post', '/children'],
        ['get', '/children/profiles'],
        ['get', `/children/${child.id}`],
        ['patch', `/children/${child.id}`],
        ['post', `/children/${child.id}/deactivate`],
        ['delete', `/children/${child.id}`],
        ['post', `/children/${child.id}/session`],
        ['get', '/auth/me'],
        ['post', '/auth/logout-all'],
        ['post', '/auth/reauthenticate'],
        ['post', '/auth/activity'],
        ['post', '/auth/lock'],
        ['get', '/probe-auth/default'],
        ['get', '/probe-auth/moderator'],
      ] as const) {
        const res = await call(method, path, kid.accessToken, { password: PASSWORD, displayName: 'x' });
        expect({ method, path, status: res.status }).toEqual({ method, path, status: 403 });
      }
      expect(await children.exists({ _id: child.id, status: 'active' })).not.toBeNull();
    });

    it('a child refresh token is refused by the parent refresh endpoint, and the reverse', async () => {
      const { kid } = await familyInChildMode();
      const asParent = await call('post', '/auth/refresh', undefined, { refreshToken: kid.refreshToken });
      expect(asParent.status).toBe(401);
      await call('get', '/child-session/me', kid.accessToken).expect(200);

      const other = await register();
      const asChild = await call('post', '/child-session/refresh', undefined, { refreshToken: other.refreshToken });
      expect(asChild.status).toBe(401);
      await call('get', '/auth/me', other.accessToken).expect(200);
    });

    it('child refresh rotates child tokens only and detects reuse', async () => {
      const { kid } = await familyInChildMode();
      const res = await call('post', '/child-session/refresh', undefined, { refreshToken: kid.refreshToken }).expect(
        200,
      );
      expect(res.body.mode).toBe('child');
      expect(res.body).not.toHaveProperty('user');
      await call('get', '/auth/me', res.body.accessToken).expect(403);
      await call('get', '/child-session/me', res.body.accessToken).expect(200);

      const reuse = await call('post', '/child-session/refresh', undefined, { refreshToken: kid.refreshToken });
      expect(reuse.body.code).toBe('refresh_token_reused');
      await call('get', '/child-session/me', res.body.accessToken).expect(401);
    });

    it('child-facing endpoints never expose the full date of birth', async () => {
      const parent = await register();
      const a = await createChild(parent.accessToken);
      await createChild(parent.accessToken, { displayName: 'يوسف', dateOfBirth: '2015-07-01', avatarId: 'boy' });
      const kid = await enter(parent.accessToken, a.id);

      const me = await call('get', '/child-session/me', kid.accessToken).expect(200);
      expect(me.body.child).toMatchObject({ id: a.id, displayName: 'سلمى' });
      expect(me.body.child).not.toHaveProperty('dateOfBirth');
      expect(me.body.parent).toEqual({ name: 'ولي أمر' });
      const siblings = await call('get', '/child-session/siblings', kid.accessToken).expect(200);
      expect(siblings.body.items).toHaveLength(2);
      const refreshed = await call('post', '/child-session/refresh', undefined, { refreshToken: kid.refreshToken });
      for (const body of [kid, me.body, siblings.body, refreshed.body]) {
        const json = JSON.stringify(body);
        expect(json).not.toContain(DOB);
        expect(json).not.toContain('2015-07-01');
        expect(json).not.toContain('dateOfBirth');
        expect(json).not.toContain('@example.com');
      }
    });

    it('works while the parent area is locked (picker and child selection only)', async () => {
      const parent = await register();
      const child = await createChild(parent.accessToken);
      await lockParentArea(parent.refreshToken);
      await call('get', '/children', parent.accessToken).expect(401);
      await call('get', '/children/profiles', parent.accessToken).expect(200);
      await enter(parent.accessToken, child.id);
    });

    it('two concurrent child selections: exactly one wins', async () => {
      const parent = await register();
      const a = await createChild(parent.accessToken);
      const b = await createChild(parent.accessToken);
      const [ra, rb] = await Promise.all([
        call('post', `/children/${a.id}/session`, parent.accessToken),
        call('post', `/children/${b.id}/session`, parent.accessToken),
      ]);
      const statuses = [ra.status, rb.status].sort();
      expect(statuses[0]).toBe(200);
      expect([401, 409]).toContain(statuses[1]);
      const session = await sessionOf(parent.refreshToken);
      expect(session?.generation).toBe(1);
    });

    it('a parent refresh racing child selection never leaves usable parent credentials', async () => {
      for (let i = 0; i < 5; i += 1) {
        const parent = await register();
        const child = await createChild(parent.accessToken);
        const [refreshed, entered] = await Promise.all([
          call('post', '/auth/refresh', undefined, { refreshToken: parent.refreshToken }),
          call('post', `/children/${child.id}/session`, parent.accessToken),
        ]);
        expect(entered.status).toBe(200);
        if (refreshed.status === 200) {
          // The refresh won the race: its tokens belong to the old generation and are dead now.
          await call('get', '/auth/me', refreshed.body.accessToken).expect(401);
          const again = await call('post', '/auth/refresh', undefined, { refreshToken: refreshed.body.refreshToken });
          expect(again.status).toBe(401);
        }
        const session = await sessionOf(parent.refreshToken);
        expect(session).toMatchObject({ mode: 'child', revokedAt: null });
        await call('get', '/child-session/me', entered.body.accessToken).expect(200);
      }
    });
  });

  // ---------- switching ----------

  describe('switching siblings', () => {
    it('switches without a password; the previous child tokens stop working', async () => {
      const parent = await register();
      const a = await createChild(parent.accessToken);
      const b = await createChild(parent.accessToken, { displayName: 'يوسف', avatarId: 'boy' });
      const kid = await enter(parent.accessToken, a.id);

      const res = await call('post', '/child-session/switch', kid.accessToken, { childId: b.id }).expect(200);
      expect(res.body.child.id).toBe(b.id);
      expect((await call('get', '/child-session/me', kid.accessToken)).body.code).toBe('session_mode_changed');
      const oldRefresh = await call('post', '/child-session/refresh', undefined, { refreshToken: kid.refreshToken });
      expect(oldRefresh.status).toBe(401);
      const me = await call('get', '/child-session/me', res.body.accessToken).expect(200);
      expect(me.body.child.id).toBe(b.id);
    });

    it("refuses another parent's child (404) and deactivated siblings (409)", async () => {
      const parent = await register();
      const a = await createChild(parent.accessToken);
      const b = await createChild(parent.accessToken);
      await call('post', `/children/${b.id}/deactivate`, parent.accessToken).expect(200);
      const stranger = await register();
      const foreign = await createChild(stranger.accessToken);
      const kid = await enter(parent.accessToken, a.id);

      const toForeign = await call('post', '/child-session/switch', kid.accessToken, { childId: foreign.id });
      expect(toForeign.status).toBe(404);
      const toInactive = await call('post', '/child-session/switch', kid.accessToken, { childId: b.id });
      expect(toInactive.status).toBe(409);
      expect(toInactive.body.code).toBe('child_inactive');
      await call('get', '/child-session/me', kid.accessToken).expect(200);
    });

    it('a child refresh racing a switch cannot restore the previous child', async () => {
      for (let i = 0; i < 5; i += 1) {
        const parent = await register();
        const a = await createChild(parent.accessToken);
        const b = await createChild(parent.accessToken);
        const kid = await enter(parent.accessToken, a.id);
        const [refreshed, switched] = await Promise.all([
          call('post', '/child-session/refresh', undefined, { refreshToken: kid.refreshToken }),
          call('post', '/child-session/switch', kid.accessToken, { childId: b.id }),
        ]);
        expect(switched.status).toBe(200);
        if (refreshed.status === 200) {
          await call('get', '/child-session/me', refreshed.body.accessToken).expect(401);
          const again = await call('post', '/child-session/refresh', undefined, {
            refreshToken: refreshed.body.refreshToken,
          });
          expect(again.status).toBe(401);
        }
        const me = await call('get', '/child-session/me', switched.body.accessToken).expect(200);
        expect(me.body.child.id).toBe(b.id);
      }
    });
  });

  // ---------- returning to parent mode ----------

  describe('returning to parent mode', () => {
    it('requires the parent password, verified on the server', async () => {
      const { kid } = await familyInChildMode();
      const wrong = await call('post', '/child-session/exit', kid.accessToken, { password: 'not the password' });
      expect(wrong.status).toBe(401);
      expect(wrong.body.code).toBe('invalid_credentials');
      await call('post', '/child-session/exit', kid.accessToken, {}).expect(400);
      await call('get', '/child-session/me', kid.accessToken).expect(200);
    });

    it('revokes the child session, rotates credentials and issues new parent tokens', async () => {
      const { parent, kid } = await familyInChildMode();
      const res = await call('post', '/child-session/exit', kid.accessToken, { password: PASSWORD }).expect(200);
      expect(res.body).toMatchObject({ mode: 'parent', locked: false, user: { id: parent.user.id } });

      await call('get', '/child-session/me', kid.accessToken).expect(401);
      const childRefresh = await call('post', '/child-session/refresh', undefined, { refreshToken: kid.refreshToken });
      expect(childRefresh.status).toBe(401);
      await call('get', '/children', res.body.accessToken).expect(200);
      expect(res.body.refreshToken).not.toBe(parent.refreshToken);
    });

    it('old parent tokens stay invalid even after returning to parent mode', async () => {
      const { parent, kid } = await familyInChildMode();
      await call('post', '/child-session/exit', kid.accessToken, { password: PASSWORD }).expect(200);
      expect((await call('get', '/auth/me', parent.accessToken)).body.code).toBe('session_mode_changed');
      const refresh = await call('post', '/auth/refresh', undefined, { refreshToken: parent.refreshToken });
      expect(refresh.status).toBe(401);
    });

    it('shares the progressive login throttle of the account', async () => {
      const { parent, kid } = await familyInChildMode();
      for (let i = 0; i < 6; i += 1) {
        await call('post', '/child-session/exit', kid.accessToken, { password: `wrong-${i}` }).expect(401);
      }
      const throttled = await call('post', '/child-session/exit', kid.accessToken, { password: PASSWORD });
      expect(throttled.status).toBe(429);
      expect(throttled.body.code).toBe('login_throttled');
      const login = await call('post', '/auth/login', undefined, { email: parent.email, password: PASSWORD });
      expect(login.status).toBe(429);
    });

    it('two concurrent exits: exactly one returns parent tokens', async () => {
      const { kid } = await familyInChildMode();
      const results = await Promise.all([
        call('post', '/child-session/exit', kid.accessToken, { password: PASSWORD }),
        call('post', '/child-session/exit', kid.accessToken, { password: PASSWORD }),
      ]);
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    });
  });

  // ---------- revocation ----------

  describe('revocation', () => {
    it('deactivating a child ends its sessions; it cannot start or restore one until reactivated', async () => {
      const parentA = await register();
      const child = await createChild(parentA.accessToken);
      const kid = await enter(parentA.accessToken, child.id);
      // The parent manages profiles from another device.
      const other = await call('post', '/auth/login', undefined, { email: parentA.email, password: PASSWORD });
      await call('post', `/children/${child.id}/deactivate`, other.body.accessToken).expect(200);

      await call('get', '/child-session/me', kid.accessToken).expect(401);
      await call('post', '/child-session/refresh', undefined, { refreshToken: kid.refreshToken }).expect(401);
      const start = await call('post', `/children/${child.id}/session`, other.body.accessToken);
      expect(start.status).toBe(409);
      expect(start.body.code).toBe('child_inactive');

      await call('post', `/children/${child.id}/activate`, other.body.accessToken).expect(200);
      await enter(other.body.accessToken, child.id);
    });

    it('a deactivation racing a session start cannot leave a working child session', async () => {
      const parent = await register();
      const child = await createChild(parent.accessToken);
      const other = await call('post', '/auth/login', undefined, { email: parent.email, password: PASSWORD });
      const [started] = await Promise.all([
        call('post', `/children/${child.id}/session`, parent.accessToken),
        call('post', `/children/${child.id}/deactivate`, other.body.accessToken),
      ]);
      if (started.status === 200) {
        await call('get', '/child-session/me', started.body.accessToken).expect(401);
        await call('post', '/child-session/refresh', undefined, { refreshToken: started.body.refreshToken }).expect(
          401,
        );
      }
    });

    it('deleting a child ends its sessions; it cannot start or restore one', async () => {
      const parent = await register();
      const child = await createChild(parent.accessToken);
      const kid = await enter(parent.accessToken, child.id);
      const other = await call('post', '/auth/login', undefined, { email: parent.email, password: PASSWORD });
      await call('delete', `/children/${child.id}`, other.body.accessToken).expect(204);

      await call('get', '/child-session/me', kid.accessToken).expect(401);
      await call('post', '/child-session/refresh', undefined, { refreshToken: kid.refreshToken }).expect(401);
      await call('post', `/children/${child.id}/session`, other.body.accessToken).expect(404);
      const session = await sessionOf(kid.refreshToken);
      expect(session?.revokedReason).toBe('child_deleted');
    });

    it('logout from child mode signs the device out completely (no password)', async () => {
      const { kid } = await familyInChildMode();
      await call('post', '/auth/logout', undefined, { refreshToken: kid.refreshToken }).expect(204);
      await call('get', '/child-session/me', kid.accessToken).expect(401);
      await call('post', '/child-session/refresh', undefined, { refreshToken: kid.refreshToken }).expect(401);
      await call('post', '/child-session/exit', kid.accessToken, { password: PASSWORD }).expect(401);
    });

    it('logout-all from another device ends child sessions too', async () => {
      const { parent, kid } = await familyInChildMode();
      const other = await call('post', '/auth/login', undefined, { email: parent.email, password: PASSWORD });
      await call('post', '/auth/logout-all', other.body.accessToken).expect(204);
      await call('get', '/child-session/me', kid.accessToken).expect(401);
      await call('post', '/child-session/refresh', undefined, { refreshToken: kid.refreshToken }).expect(401);
    });
  });

  // ---------- parent inactivity lock ----------

  describe('parent area inactivity lock', () => {
    it('locks parent-only routes on the server; refresh does not unlock', async () => {
      const parent = await register();
      await lockParentArea(parent.refreshToken);
      const locked = await call('get', '/children', parent.accessToken);
      expect(locked.status).toBe(401);
      expect(locked.body.code).toBe('parent_locked');
      await call('get', '/auth/me', parent.accessToken).expect(401);
      await call('post', '/auth/logout-all', parent.accessToken).expect(401);

      const refreshed = await call('post', '/auth/refresh', undefined, { refreshToken: parent.refreshToken });
      expect(refreshed.status).toBe(200);
      expect(refreshed.body.locked).toBe(true);
      await call('get', '/children', refreshed.body.accessToken).expect(401);
    });

    it('unlocks only with server-side password reauthentication', async () => {
      const parent = await register();
      await lockParentArea(parent.refreshToken);
      const wrong = await call('post', '/auth/reauthenticate', parent.accessToken, { password: 'nope nope' });
      expect(wrong.status).toBe(401);
      expect(wrong.body.code).toBe('invalid_credentials');

      const ok = await call('post', '/auth/reauthenticate', parent.accessToken, { password: PASSWORD }).expect(200);
      expect(ok.body.locked).toBe(false);
      await call('get', '/children', ok.body.accessToken).expect(200);
      // The tokens from before the unlock are dead.
      expect((await call('get', '/children', parent.accessToken)).body.code).toBe('session_mode_changed');
      await call('post', '/auth/refresh', undefined, { refreshToken: parent.refreshToken }).expect(401);
    });

    it('activity keeps the parent area unlocked', async () => {
      const parent = await register();
      const sid = parent.refreshToken.split('.')[0];
      await sessions.updateOne({ _id: sid }, { $set: { parentActiveAt: new Date(Date.now() - 2 * 60_000) } });
      await call('post', '/auth/activity', parent.accessToken).expect(204);
      const session = await sessions.findById(sid).lean();
      expect(Date.now() - (session?.parentActiveAt?.getTime() ?? 0)).toBeLessThan(5_000);
    });

    it('POST /auth/lock locks the parent area immediately', async () => {
      const parent = await register();
      await call('get', '/children', parent.accessToken).expect(200);
      await call('post', '/auth/lock', parent.accessToken).expect(204);
      expect((await call('get', '/children', parent.accessToken)).body.code).toBe('parent_locked');
      await call('get', '/children/profiles', parent.accessToken).expect(200);
      const ok = await call('post', '/auth/reauthenticate', parent.accessToken, { password: PASSWORD }).expect(200);
      await call('get', '/children', ok.body.accessToken).expect(200);
    });

    it('a locked session cannot be revived by activity', async () => {
      const parent = await register();
      await lockParentArea(parent.refreshToken);
      await call('post', '/auth/activity', parent.accessToken).expect(401);
      await call('get', '/children', parent.accessToken).expect(401);
    });

    it('child mode is not affected by parent inactivity', async () => {
      const { kid } = await familyInChildMode();
      await lockParentArea(kid.refreshToken);
      await call('get', '/child-session/me', kid.accessToken).expect(200);
      await call('post', '/child-session/refresh', undefined, { refreshToken: kid.refreshToken }).expect(200);
    });

    it('returning from child mode with the password unlocks the parent area', async () => {
      const { kid } = await familyInChildMode();
      await lockParentArea(kid.refreshToken);
      const res = await call('post', '/child-session/exit', kid.accessToken, { password: PASSWORD }).expect(200);
      await call('get', '/children', res.body.accessToken).expect(200);
    });
  });

  // ---------- tokens and session limits ----------

  describe('tokens and session limits', () => {
    it('rejects child-typed tokens with the parent audience and parent-typed tokens with the child audience', async () => {
      const { parent, child, kid } = await familyInChildMode();
      const session = await sessionOf(kid.refreshToken);
      const sid = session!._id.toHexString();
      const childClaims = { sub: child.id, pid: parent.user.id, sid, gen: session!.generation, typ: 'child' };
      const wrongAudience = await jwt.signAsync(childClaims);
      await call('get', '/child-session/me', wrongAudience).expect(401);
      const parentOnChildAudience = await jwt.signAsync(
        { sub: parent.user.id, role: 'parent', sid, gen: session!.generation, typ: 'access' },
        { audience: 'creativity-world-app:child' },
      );
      await call('get', '/child-session/me', parentOnChildAudience).expect(401);
      await call('get', '/children/profiles', parentOnChildAudience).expect(401);
    });

    it('accepts Phase 2 access tokens (no generation) as generation 0', async () => {
      const parent = await register();
      const sid = parent.refreshToken.split('.')[0];
      const legacy = await jwt.signAsync({ sub: parent.user.id, role: 'parent', sid, typ: 'access' });
      await call('get', '/auth/me', legacy).expect(200);
    });

    it('upgrades Phase 2 sessions to locked parent sessions with a hard limit', async () => {
      const parent = await register();
      const sid = new Types.ObjectId();
      const createdAt = new Date(Date.now() - 24 * 3600 * 1000);
      await sessions.collection.insertOne({
        _id: sid,
        userId: new Types.ObjectId(parent.user.id),
        role: 'parent',
        tokenHash: 'x'.repeat(43),
        previousTokenHashes: [],
        expiresAt: new Date(Date.now() + 3600_000),
        revokedAt: null,
        createdAt,
        updatedAt: createdAt,
      });
      await (app.get(SessionsService) as unknown as { upgradeLegacySessions(): Promise<void> }).upgradeLegacySessions();
      const upgraded = await sessions.findById(sid).lean();
      expect(upgraded).toMatchObject({ mode: 'parent', generation: 0, childId: null, parentActiveAt: null });
      expect(upgraded?.absoluteExpiresAt.getTime()).toBe(createdAt.getTime() + 90 * 24 * 3600 * 1000);
    });

    it('refresh never extends a session past its absolute limit', async () => {
      const parent = await register();
      const sid = parent.refreshToken.split('.')[0];
      const limit = new Date(Date.now() + 3600_000);
      await sessions.updateOne({ _id: sid }, { $set: { absoluteExpiresAt: limit } });
      const res = await call('post', '/auth/refresh', undefined, { refreshToken: parent.refreshToken }).expect(200);
      const session = await sessions.findById(sid).lean();
      expect(session?.expiresAt.getTime()).toBeLessThanOrEqual(limit.getTime());

      await sessions.updateOne({ _id: sid }, { $set: { absoluteExpiresAt: new Date(Date.now() - 1000) } });
      await call('post', '/auth/refresh', undefined, { refreshToken: res.body.refreshToken }).expect(401);
      await call('get', '/auth/me', res.body.accessToken).expect(401);
    });

    it('new sessions get an absolute limit of SESSION_MAX_DAYS', async () => {
      const parent = await register();
      const session = await sessionOf(parent.refreshToken);
      const days = (session!.absoluteExpiresAt.getTime() - session!.createdAt.getTime()) / (24 * 3600 * 1000);
      expect(Math.round(days)).toBe(90);
      expect(session!.expiresAt.getTime()).toBeLessThanOrEqual(session!.absoluteExpiresAt.getTime());
    });
  });
});
