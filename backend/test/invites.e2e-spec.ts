import { getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import request from 'supertest';

import { Session } from '../src/auth/schemas/session.schema';
import { User } from '../src/users/user.schema';

import { createTestApp, TEST_CONSENT, TEST_INVITE_CODE, TEST_INVITE_HASH } from './create-test-app';

const BASE = '/creativity-api/v1';
const PASSWORD = 'correct horse battery';

let ipCounter = 1;
const freshIp = () => `10.6.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
let emailCounter = 1;
const freshEmail = () => `invite-parent${emailCounter++}@example.com`;

describe('Closed beta invitation codes (e2e)', () => {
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
      INVITE_CODE_REQUIRED: 'true',
      INVITE_CODE_HASHES: TEST_INVITE_HASH,
    });
    http = request(app.getHttpServer());
    users = app.get(getModelToken(User.name));
    sessions = app.get(getModelToken(Session.name));
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  const post = (url: string, body: object, ip = freshIp()) =>
    http.post(`${BASE}${url}`).set('X-Forwarded-For', ip).send(body);
  const get = (url: string, token: string) =>
    http.get(`${BASE}${url}`).set('X-Forwarded-For', freshIp()).set('Authorization', `Bearer ${token}`);
  const registration = (extra: object = {}) => ({
    name: 'ولي أمر',
    email: freshEmail(),
    password: PASSWORD,
    ...TEST_CONSENT,
    ...extra,
  });

  it('registration needs a valid code; letter case, spaces and dashes do not matter', async () => {
    const missing = await post('/auth/register', registration()).expect(403);
    expect(missing.body.code).toBe('beta_access_required');
    const wrong = await post('/auth/register', registration({ inviteCode: 'WRONG-CODE-1' })).expect(400);
    expect(wrong.body.code).toBe('invalid_invite_code');
    await post('/auth/register', registration({ inviteCode: '<script>' })).expect(400);
    const ok = await post('/auth/register', registration({ inviteCode: ' abcd 2345-xyz ' })).expect(201);
    await get('/auth/me', ok.body.accessToken).expect(200);
    // No account was created by the refused attempts.
    expect(await users.countDocuments({ betaAccessAt: null }).exec()).toBe(0);
  });

  it('wrong codes are throttled per client address', async () => {
    const ip = '10.6.250.250';
    for (let i = 0; i < 5; i++) {
      await post('/auth/register', registration({ inviteCode: `WRONG-${i}-XYZ` }), ip).expect(400);
    }
    const limited = await post('/auth/register', registration({ inviteCode: TEST_INVITE_CODE }), ip).expect(429);
    expect(limited.body.code).toBe('invite_code_throttled');
    // Other addresses are not affected.
    await post('/auth/register', registration({ inviteCode: TEST_INVITE_CODE })).expect(201);
  });

  it('accounts and sessions from before the closed beta cannot bypass it', async () => {
    const body = registration({ inviteCode: TEST_INVITE_CODE });
    const res = await post('/auth/register', body).expect(201);
    // An account (and session) created while codes were not required.
    await users.updateOne({ email: body.email }, { $set: { betaAccessAt: null } }).exec();
    await sessions.updateMany({ userId: res.body.user.id }, { $set: { betaAccess: false } }).exec();

    const blocked = await get('/auth/me', res.body.accessToken).expect(401);
    expect(blocked.body.code).toBe('beta_access_required');
    const refresh = await post('/auth/refresh', { refreshToken: res.body.refreshToken }).expect(401);
    expect(refresh.body.code).toBe('beta_access_required');

    const login = await post('/auth/login', { email: body.email, password: PASSWORD }).expect(403);
    expect(login.body.code).toBe('beta_access_required');
    // Wrong password first: the code is never checked (and nothing reveals whether it was right).
    await post('/auth/login', { email: body.email, password: 'wrong password', inviteCode: TEST_INVITE_CODE }).expect(
      401,
    );
    const redeemed = await post('/auth/login', {
      email: body.email,
      password: PASSWORD,
      inviteCode: TEST_INVITE_CODE,
    }).expect(200);
    await get('/auth/me', redeemed.body.accessToken).expect(200);
    // Redeemed once: later logins need no code.
    await post('/auth/login', { email: body.email, password: PASSWORD }).expect(200);
  });

  it('child sessions of a session without beta access end too', async () => {
    const body = registration({ inviteCode: TEST_INVITE_CODE });
    const parent = (await post('/auth/register', body).expect(201)).body;
    const child = await http
      .post(`${BASE}/children`)
      .set('X-Forwarded-For', freshIp())
      .set('Authorization', `Bearer ${parent.accessToken}`)
      .send({ displayName: 'سلمى', dateOfBirth: '2018-01-01', avatarId: 'girl-1' })
      .expect(201);
    const kid = await http
      .post(`${BASE}/children/${child.body.id}/session`)
      .set('X-Forwarded-For', freshIp())
      .set('Authorization', `Bearer ${parent.accessToken}`)
      .expect(200);
    await get('/child-session/me', kid.body.accessToken).expect(200);
    await sessions.updateMany({ userId: parent.user.id }, { $set: { betaAccess: false } }).exec();
    const res = await get('/child-session/me', kid.body.accessToken).expect(401);
    expect(res.body.code).toBe('beta_access_required');
    const refresh = await post('/child-session/refresh', { refreshToken: kid.body.refreshToken }).expect(401);
    expect(refresh.body.code).toBe('beta_access_required');
  });
});
