import { randomBytes, scryptSync } from 'node:crypto';

import { getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { JwtService } from '@nestjs/jwt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import request from 'supertest';

import { formatHash } from '../src/auth/password-hasher.service';
import { Session } from '../src/auth/schemas/session.schema';
import { User } from '../src/users/user.schema';

import { createTestApp, TEST_CONSENT, TEST_DB_NAME, TEST_JWT_SECRET } from './create-test-app';

const BASE = '/creativity-api/v1';
const PASSWORD = 'correct horse battery';

let ipCounter = 1;
/** A fresh client IP (via X-Forwarded-For, trusted proxy) so per-IP limits don't leak between tests. */
const freshIp = () => `10.0.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
let emailCounter = 1;
const freshEmail = () => `parent${emailCounter++}@example.com`;

describe('Auth (e2e)', () => {
  let mongo: MongoMemoryServer;
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let users: Model<User>;
  let sessions: Model<Session>;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    app = await createTestApp({
      NODE_ENV: 'test',
      MONGODB_URI: mongo.getUri(),
      API_BASE_PATH: '/creativity-api',
      CORS_ORIGINS: 'https://localhost',
      THROTTLE_LIMIT: '1000',
    });
    http = request(app.getHttpServer());
    users = app.get(getModelToken(User.name));
    sessions = app.get(getModelToken(Session.name));
  });

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  async function register(email = freshEmail(), ip = freshIp()) {
    const res = await http
      .post(`${BASE}/auth/register`)
      .set('X-Forwarded-For', ip)
      .send({ name: 'ولي أمر', email, password: PASSWORD, ...TEST_CONSENT })
      .expect(201);
    return { email, ...res.body } as {
      email: string;
      accessToken: string;
      refreshToken: string;
      user: { id: string; role: string };
    };
  }

  const login = (email: string, password: string, ip = freshIp()) =>
    http.post(`${BASE}/auth/login`).set('X-Forwarded-For', ip).send({ email, password });
  const refresh = (refreshToken: string) =>
    http.post(`${BASE}/auth/refresh`).set('X-Forwarded-For', freshIp()).send({ refreshToken });
  const me = (accessToken?: string) => {
    const req = http.get(`${BASE}/auth/me`);
    return accessToken ? req.set('Authorization', `Bearer ${accessToken}`) : req;
  };

  it('uses the separate test database', () => {
    expect(users.db.name).toBe(TEST_DB_NAME);
  });

  describe('registration', () => {
    it('creates a parent account and signs it in', async () => {
      const email = freshEmail();
      const res = await http
        .post(`${BASE}/auth/register`)
        .set('X-Forwarded-For', freshIp())
        .send({ name: '  أحمد  ', email: `  ${email.toUpperCase()} `, password: PASSWORD, ...TEST_CONSENT })
        .expect(201);

      expect(res.body.user).toMatchObject({ name: 'أحمد', email, role: 'parent', emailVerified: false });
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body.refreshToken).toMatch(/^[a-f0-9]{24}\.[A-Za-z0-9_-]{43}$/);
      expect(res.body.accessTokenExpiresIn).toBe(15 * 60);
      await me(res.body.accessToken).expect(200);
    });

    it('never returns or stores secrets in plain form', async () => {
      const { email, refreshToken } = await register();
      const stored = await users.findOne({ email }).select('+passwordHash').lean();
      expect(stored?.passwordHash).toMatch(/^\$scrypt\$v=1\$ln=15,r=8,p=3\$[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=$/);
      expect(stored?.passwordHash).not.toContain(PASSWORD);
      expect(stored?.emailVerifiedAt).toBeNull();

      const session = await sessions.findById(refreshToken.split('.')[0]).lean();
      expect(session?.tokenHash).toMatch(/^[a-f0-9]{64}$/);
      expect(JSON.stringify(session)).not.toContain(refreshToken.split('.')[1]);

      const res = await login(email, PASSWORD).expect(200);
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|tokenHash|scrypt|failedLogin/);
    });

    it('can only create parent accounts', async () => {
      const email = freshEmail();
      const res = await http
        .post(`${BASE}/auth/register`)
        .set('X-Forwarded-For', freshIp())
        .send({ name: 'Mallory', email, password: PASSWORD, role: 'moderator', ...TEST_CONSENT })
        .expect(400);
      expect(JSON.stringify(res.body.message)).toContain('role');
      expect(await users.countDocuments({ email })).toBe(0);
      expect(await users.countDocuments({ role: { $ne: 'parent' } })).toBe(0);
    });

    it('enforces unique emails (case and spaces ignored)', async () => {
      const { email } = await register();
      const res = await http
        .post(`${BASE}/auth/register`)
        .set('X-Forwarded-For', freshIp())
        .send({ name: 'Other', email: ` ${email.toUpperCase()}`, password: 'another password', ...TEST_CONSENT })
        .expect(409);
      expect(res.body).toMatchObject({ code: 'email_taken' });
      expect(await users.countDocuments({ email })).toBe(1);
    });

    it('validates input', async () => {
      const send = (body: object) => http.post(`${BASE}/auth/register`).set('X-Forwarded-For', freshIp()).send(body);
      await send({ name: 'A', email: freshEmail(), password: PASSWORD, ...TEST_CONSENT }).expect(400);
      await send({ name: 'Valid', email: 'not-an-email', password: PASSWORD, ...TEST_CONSENT }).expect(400);
      await send({ name: 'Valid', email: freshEmail(), password: 'short', ...TEST_CONSENT }).expect(400);
      await send({ name: 'Valid', email: freshEmail(), password: 'x'.repeat(129), ...TEST_CONSENT }).expect(400);
    });

    it('needs the current legal documents and an adult birth year (neutral age gate)', async () => {
      const send = (body: object) => http.post(`${BASE}/auth/register`).set('X-Forwarded-For', freshIp()).send(body);
      const base = { name: 'ولي أمر', password: PASSWORD };
      const email = freshEmail();
      await send({ ...base, email, birthYear: 1985 }).expect(400);
      await send({ ...base, email, termsVersion: TEST_CONSENT.termsVersion }).expect(400);
      await send({ ...base, email, ...TEST_CONSENT, birthYear: 'old' }).expect(400);
      await send({ ...base, email, ...TEST_CONSENT, birthYear: 1850 }).expect(400);
      const outdated = await send({ ...base, email, ...TEST_CONSENT, termsVersion: '2000-01-01' }).expect(400);
      expect(outdated.body.code).toBe('terms_outdated');
      const minor = await send({ ...base, email, ...TEST_CONSENT, birthYear: new Date().getUTCFullYear() - 12 }).expect(
        403,
      );
      expect(minor.body.code).toBe('adult_required');
      // The refusal is neutral (says nothing about which age would pass).
      expect(JSON.stringify(minor.body)).not.toMatch(/\b18\b|year|\bage\b/i);
      expect(await users.countDocuments({ email })).toBe(0);
      await send({ ...base, email, ...TEST_CONSENT, birthYear: new Date().getUTCFullYear() - 18 }).expect(201);
    });

    it('rate limits registrations per IP', async () => {
      const ip = freshIp();
      for (let i = 0; i < 10; i++) await register(freshEmail(), ip);
      await http
        .post(`${BASE}/auth/register`)
        .set('X-Forwarded-For', ip)
        .send({ name: 'Flood', email: freshEmail(), password: PASSWORD, ...TEST_CONSENT })
        .expect(429);
    });
  });

  describe('login', () => {
    it('signs in with the right password', async () => {
      const { email } = await register();
      const res = await login(` ${email.toUpperCase()} `, PASSWORD).expect(200);
      expect(res.body.user.email).toBe(email);
      await me(res.body.accessToken).expect(200);
    });

    it('gives the same answer for a wrong password and an unknown email', async () => {
      const { email } = await register();
      const wrong = await login(email, 'wrong password').expect(401);
      const unknown = await login('nobody@example.com', 'wrong password').expect(401);
      expect(wrong.body.code).toBe('invalid_credentials');
      expect(unknown.body.code).toBe('invalid_credentials');
      expect(wrong.body.message).toBe(unknown.body.message);
    });

    it('spends a full password derivation on unknown emails too (no timing shortcut)', async () => {
      const { email } = await register();
      const time = async (who: string) => {
        const start = performance.now();
        await login(who, 'wrong password').expect(401);
        return performance.now() - start;
      };
      await time(email); // warm-up
      let known = 0;
      let unknown = 0;
      for (let i = 0; i < 3; i++) {
        known += await time(email);
        unknown += await time(`nobody${i}@example.com`);
      }
      expect(unknown).toBeGreaterThan(known * 0.5);
    });

    it('refuses an unsupported stored hash without failing or touching the account', async () => {
      const { email } = await register();
      const legacy = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaA';
      await users.updateOne({ email }, { $set: { passwordHash: legacy } });

      const res = await login(email, PASSWORD).expect(401);
      expect(res.body.code).toBe('invalid_credentials');
      const stored = await users.findOne({ email }).select('+passwordHash').lean();
      expect(stored?.passwordHash).toBe(legacy);
    });

    it('upgrades a hash made with older scrypt parameters after a successful login', async () => {
      const { email } = await register();
      const salt = randomBytes(16);
      const key = scryptSync(PASSWORD, salt, 32, { N: 2 ** 14, r: 8, p: 1 });
      await users.updateOne({ email }, { $set: { passwordHash: formatHash({ ln: 14, r: 8, p: 1 }, salt, key) } });

      await login(email, PASSWORD).expect(200);
      const stored = await users.findOne({ email }).select('+passwordHash').lean();
      expect(stored?.passwordHash).toMatch(/^\$scrypt\$v=1\$ln=15,r=8,p=3\$/);
      await login(email, PASSWORD).expect(200);
    });

    it('throttles an account progressively after 5 failures, even for the right password', async () => {
      const { email } = await register();
      for (let i = 0; i < 6; i++) await login(email, `wrong-${i}`).expect(401);

      const res = await login(email, PASSWORD).expect(429);
      expect(res.body).toMatchObject({ code: 'login_throttled' });
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(20);
      expect(Number(res.headers['retry-after'])).toBeLessThanOrEqual(30);

      // Lock expires: the right password works again and resets the counter.
      await users.updateOne({ email }, { $set: { loginLockedUntil: new Date(Date.now() - 1000) } });
      await login(email, PASSWORD).expect(200);
      const stored = await users.findOne({ email }).select('+failedLoginCount').lean();
      expect(stored?.failedLoginCount).toBe(0);
    });

    it('doubles the delay with each further failure (capped)', async () => {
      const { email } = await register();
      for (let i = 0; i < 7; i++) {
        await users.updateOne({ email }, { $set: { loginLockedUntil: null } });
        await login(email, `wrong-${i}`).expect(401);
      }
      const stored = await users.findOne({ email }).select('+loginLockedUntil +failedLoginCount').lean();
      expect(stored?.failedLoginCount).toBe(7);
      const delay = (stored?.loginLockedUntil?.getTime() ?? 0) - Date.now();
      expect(delay).toBeGreaterThan(50_000);
      expect(delay).toBeLessThanOrEqual(60_000);
    });

    it('rate limits login attempts per IP', async () => {
      const ip = freshIp();
      for (let i = 0; i < 10; i++) await login('nobody@example.com', 'x', ip).expect(401);
      await login('nobody@example.com', 'x', ip).expect(429);
    });
  });

  describe('access tokens and roles', () => {
    it('rejects missing, malformed, forged and expired tokens', async () => {
      const { user, refreshToken } = await register();
      expect((await me().expect(401)).body.code).toBe('missing_token');
      expect((await me('not-a-real-token-at-all-xyz').expect(401)).body.code).toBe('invalid_token');

      const sid = refreshToken.split('.')[0];
      const claims = { sub: user.id, role: 'parent', sid, typ: 'access' };
      const opts = { issuer: 'creativity-world-api', audience: 'creativity-world-app' };

      const forged = new JwtService({ secret: 'some-other-secret-that-is-long-enough-123' }).sign(claims, opts);
      expect((await me(forged).expect(401)).body.code).toBe('invalid_token');

      const signer = new JwtService({ secret: TEST_JWT_SECRET });
      const expired = signer.sign({ ...claims, exp: Math.floor(Date.now() / 1000) - 10 }, opts);
      expect((await me(expired).expect(401)).body.code).toBe('token_expired');

      const wrongAudience = signer.sign(claims, { ...opts, audience: 'someone-else' });
      expect((await me(wrongAudience).expect(401)).body.code).toBe('invalid_token');

      const notAccess = signer.sign({ ...claims, typ: 'refresh' }, opts);
      expect((await me(notAccess).expect(401)).body.code).toBe('invalid_token');
    });

    it('applies parent-only by default and explicit roles otherwise', async () => {
      const parent = await register();
      const bearer = `Bearer ${parent.accessToken}`;
      await http.get(`${BASE}/probe-auth/default`).set('Authorization', bearer).expect(200);
      const denied = await http.get(`${BASE}/probe-auth/moderator`).set('Authorization', bearer).expect(403);
      expect(denied.body.code).toBe('forbidden_role');

      // Moderators can only be created by an operator (directly in the database).
      const { email } = await register();
      await users.updateOne({ email }, { $set: { role: 'moderator' } });
      const moderator = await login(email, PASSWORD).expect(200);
      const modBearer = `Bearer ${moderator.body.accessToken}`;
      await http.get(`${BASE}/probe-auth/moderator`).set('Authorization', modBearer).expect(200);
      await http.get(`${BASE}/probe-auth/default`).set('Authorization', modBearer).expect(403);
      await me(moderator.body.accessToken).expect(200);
    });
  });

  describe('refresh token rotation', () => {
    it('issues a new pair and invalidates the old refresh token', async () => {
      const first = await register();
      const res = await refresh(first.refreshToken).expect(200);
      expect(res.body.refreshToken).not.toBe(first.refreshToken);
      expect(res.body.refreshToken.split('.')[0]).toBe(first.refreshToken.split('.')[0]);
      await me(res.body.accessToken).expect(200);
      await refresh(res.body.refreshToken).expect(200);
    });

    it('treats reuse of a rotated token as theft and ends the session', async () => {
      const first = await register();
      const second = (await refresh(first.refreshToken).expect(200)).body;

      const reuse = await refresh(first.refreshToken).expect(401);
      expect(reuse.body.code).toBe('refresh_token_reused');
      // The legitimate newer tokens die with the session.
      expect((await refresh(second.refreshToken).expect(401)).body.code).toBe('invalid_refresh_token');
      expect((await me(second.accessToken).expect(401)).body.code).toBe('session_revoked');
    });

    it('lets only one of two concurrent refreshes succeed', async () => {
      const { refreshToken } = await register();
      const results = await Promise.all([refresh(refreshToken), refresh(refreshToken), refresh(refreshToken)]);
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    });

    it('rejects malformed, unknown and expired refresh tokens', async () => {
      await refresh('garbage').expect(401);
      await refresh(`${'a'.repeat(24)}.${'b'.repeat(43)}`).expect(401);

      const { refreshToken } = await register();
      await sessions.updateOne(
        { _id: refreshToken.split('.')[0] },
        { $set: { expiresAt: new Date(Date.now() - 1000) } },
      );
      expect((await refresh(refreshToken).expect(401)).body.code).toBe('invalid_refresh_token');
    });
  });

  describe('logout', () => {
    it('revokes the session immediately, and is idempotent', async () => {
      const { accessToken, refreshToken } = await register();
      await http.post(`${BASE}/auth/logout`).send({ refreshToken }).expect(204);
      expect((await me(accessToken).expect(401)).body.code).toBe('session_revoked');
      await refresh(refreshToken).expect(401);
      await http.post(`${BASE}/auth/logout`).send({ refreshToken }).expect(204);
      await http.post(`${BASE}/auth/logout`).send({ refreshToken: 'garbage' }).expect(204);
    });

    it('logout-all ends every session of the account only', async () => {
      const { email, accessToken } = await register();
      const phone = (await login(email, PASSWORD).expect(200)).body;
      const other = await register();

      await http.post(`${BASE}/auth/logout-all`).set('Authorization', `Bearer ${accessToken}`).expect(204);
      await me(accessToken).expect(401);
      await me(phone.accessToken).expect(401);
      await refresh(phone.refreshToken).expect(401);
      await me(other.accessToken).expect(200);
    });

    it('requires authentication for logout-all', async () => {
      await http.post(`${BASE}/auth/logout-all`).expect(401);
    });
  });
});
