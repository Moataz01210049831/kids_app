import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createServer } from 'node:net';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';

import { createTestApp, TEST_INVITE_HASH } from './create-test-app';

const BASE = '/creativity-api';
const SWAGGER_USER = 'docs-admin';
const SWAGGER_PASSWORD = 'a-very-long-docs-password';

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() =>
        typeof address === 'object' && address ? resolve(address.port) : reject(new Error('no port')),
      );
    });
  });
}

const basic = (user: string, password: string) => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

describe('API (production, database down at startup)', () => {
  let port: number;
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let mongo: MongoMemoryServer | undefined;

  beforeAll(async () => {
    port = await freePort();
    app = await createTestApp({
      NODE_ENV: 'production',
      MONGODB_URI: `mongodb://127.0.0.1:${port}`,
      ARTWORK_STORAGE_PATH: mkdtempSync(path.join(tmpdir(), 'artworks-prod-')),
      // Closed beta is on by default in production: a test-only invitation hash.
      INVITE_CODE_HASHES: TEST_INVITE_HASH,
      API_BASE_PATH: BASE,
      CORS_ORIGINS: 'https://localhost',
      SWAGGER_ENABLED: 'true',
      SWAGGER_USER,
      SWAGGER_PASSWORD,
    });
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  it('starts and stays alive without the database', async () => {
    await http.get(`${BASE}/v1/health`).expect(200);
  });

  it('reports not ready while the database is unreachable', async () => {
    const res = await http.get(`${BASE}/v1/health/ready`).expect(503);
    expect(res.body).toMatchObject({ statusCode: 503, message: 'Database not reachable' });
    expect(JSON.stringify(res.body)).not.toContain(String(port));
  });

  it('becomes ready once the database comes up, without a restart', async () => {
    mongo = await MongoMemoryServer.create({ instance: { port, ip: '127.0.0.1' } });
    const deadline = Date.now() + 45_000;
    let status = 0;
    while (Date.now() < deadline) {
      status = (await http.get(`${BASE}/v1/health/ready`)).status;
      if (status === 200) break;
      await new Promise((r) => setTimeout(r, 1_000));
    }
    expect(status).toBe(200);
  });

  describe('Swagger in production', () => {
    it('requires credentials', async () => {
      const res = await http.get(`${BASE}/docs`).expect(401);
      expect(res.headers['www-authenticate']).toMatch(/^Basic/);
      await http.get(`${BASE}/docs-json`).expect(401);
      await http.get(`${BASE}/docs/swagger-ui-init.js`).expect(401);
    });

    it('rejects wrong credentials', async () => {
      await http.get(`${BASE}/docs`).set('Authorization', basic(SWAGGER_USER, 'wrong')).expect(401);
      await http.get(`${BASE}/docs`).set('Authorization', 'Bearer x').expect(401);
    });

    it('serves the docs with the right credentials', async () => {
      await http.get(`${BASE}/docs`).set('Authorization', basic(SWAGGER_USER, SWAGGER_PASSWORD)).expect(200);
      await http.get(`${BASE}/docs-json`).set('Authorization', basic(SWAGGER_USER, SWAGGER_PASSWORD)).expect(200);
    });
  });

  it('hides internal error details in production too', async () => {
    const res = await http.get(`${BASE}/v1/probe/crash`).expect(500);
    expect(JSON.stringify(res.body)).not.toMatch(/hunter2|mongodb/);
  });
});
