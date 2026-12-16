import type { NestExpressApplication } from '@nestjs/platform-express';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';

import { createTestApp } from './create-test-app';

const BASE = '/creativity-api';

describe('API (development, database up)', () => {
  let mongo: MongoMemoryServer;
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    app = await createTestApp({
      NODE_ENV: 'development',
      MONGODB_URI: mongo.getUri(),
      API_BASE_PATH: BASE,
      CORS_ORIGINS: 'https://localhost,http://localhost:4200',
      THROTTLE_LIMIT: '5',
      THROTTLE_TTL_SECONDS: '60',
    });
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  describe('URL prefix', () => {
    it('serves routes with the public prefix', async () => {
      const res = await http.get(`${BASE}/v1/health`).expect(200);
      expect(res.body).toMatchObject({ status: 'ok' });
    });

    it('also serves them when the proxy already stripped the prefix', async () => {
      await http.get('/v1/health').expect(200);
    });

    it('requires the version prefix', async () => {
      await http.get(`${BASE}/health`).expect(404);
    });
  });

  describe('health', () => {
    it('reports the database as ready', async () => {
      const res = await http.get(`${BASE}/v1/health/ready`).expect(200);
      expect(res.body).toEqual({ status: 'ok', database: 'up', storage: 'up' });
    });

    it('is not rate limited', async () => {
      for (let i = 0; i < 8; i++) await http.get(`${BASE}/v1/health`).expect(200);
    });
  });

  describe('errors', () => {
    it('returns the standard JSON error with a request id for unknown routes', async () => {
      const res = await http.get(`${BASE}/v1/nope?secret=1`).expect(404);
      expect(res.body).toMatchObject({ statusCode: 404, error: 'Not Found', path: `${BASE}/v1/nope` });
      expect(res.body.requestId).toBe(res.headers['x-request-id']);
      expect(JSON.stringify(res.body)).not.toContain('secret');
    });

    it('returns JSON (not HTML) outside the versioned routes', async () => {
      const res = await http.get(`${BASE}/whatever`).expect(404);
      expect(res.headers['content-type']).toMatch(/json/);
      expect(res.body).toMatchObject({ statusCode: 404 });
    });

    it('keeps a well-formed incoming request id', async () => {
      const res = await http.get(`${BASE}/v1/health`).set('X-Request-Id', 'abc-12345678').expect(200);
      expect(res.headers['x-request-id']).toBe('abc-12345678');
      const bad = await http.get(`${BASE}/v1/health`).set('X-Request-Id', '<script>').expect(200);
      expect(bad.headers['x-request-id']).not.toBe('<script>');
    });

    it('hides internal error details', async () => {
      const res = await http.get(`${BASE}/v1/probe/crash`).expect(500);
      expect(res.body).toMatchObject({ statusCode: 500, error: 'Internal Server Error' });
      expect(JSON.stringify(res.body)).not.toMatch(/hunter2|mongodb|E11000|stack/);
    });

    it('rejects malformed JSON with a 400', async () => {
      const res = await http
        .post(`${BASE}/v1/probe`)
        .set('Content-Type', 'application/json')
        .send('{"name":')
        .expect(400);
      expect(res.body).toMatchObject({ statusCode: 400 });
    });

    it('rejects oversized bodies', async () => {
      await http
        .post(`${BASE}/v1/probe`)
        .send({ name: 'x'.repeat(200_000) })
        .expect(413);
    });
  });

  describe('validation', () => {
    it('accepts a valid body', async () => {
      await http.post(`${BASE}/v1/probe`).send({ name: 'ليان' }).expect(201, { name: 'ليان' });
    });

    it('rejects unknown fields and invalid values without echoing them', async () => {
      const res = await http.post(`${BASE}/v1/probe`).send({ name: '', role: 'admin' }).expect(400);
      expect(res.body.message).toEqual(
        expect.arrayContaining([expect.stringMatching(/role/), expect.stringMatching(/name/)]),
      );
      expect(JSON.stringify(res.body)).not.toContain('admin');
    });
  });

  describe('security headers and CORS', () => {
    it('sets helmet headers and hides the framework', async () => {
      const res = await http.get(`${BASE}/v1/health`).expect(200);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['content-security-policy']).toBeDefined();
      expect(res.headers['x-powered-by']).toBeUndefined();
    });

    it('allows configured origins (Capacitor Android WebView)', async () => {
      const res = await http.get(`${BASE}/v1/health`).set('Origin', 'https://localhost').expect(200);
      expect(res.headers['access-control-allow-origin']).toBe('https://localhost');
    });

    it('answers preflight requests for allowed origins', async () => {
      const res = await http
        .options(`${BASE}/v1/probe`)
        .set('Origin', 'http://localhost:4200')
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'content-type,authorization');
      expect(res.status).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe('http://localhost:4200');
    });

    it('does not allow other origins', async () => {
      const res = await http.get(`${BASE}/v1/health`).set('Origin', 'https://evil.example');
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('rate limiting', () => {
    it('returns 429 after the limit', async () => {
      for (let i = 0; i < 5; i++) await http.get(`${BASE}/v1/probe/limited`).expect(200);
      const res = await http.get(`${BASE}/v1/probe/limited`).expect(429);
      expect(res.body).toMatchObject({ statusCode: 429 });
    });
  });

  describe('Swagger (development)', () => {
    it('serves the UI and the OpenAPI document under the prefix', async () => {
      const ui = await http.get(`${BASE}/docs`).expect(200);
      expect(ui.text).toContain('swagger-ui');
      const doc = await http.get(`${BASE}/docs-json`).expect(200);
      expect(Object.keys(doc.body.paths)).toEqual(expect.arrayContaining(['/v1/health', '/v1/health/ready']));
      expect(doc.body.servers).toEqual([{ url: BASE }]);
    });

    it('serves the UI assets with relative URLs', async () => {
      await http.get(`${BASE}/docs/swagger-ui-init.js`).expect(200);
    });
  });
});
