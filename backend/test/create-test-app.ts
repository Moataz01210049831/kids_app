import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';

import { TERMS_VERSION } from '../src/legal/terms';

import { AuthProbeController, ProbeController } from './probe.controller';

export const TEST_JWT_SECRET = 'test-only-secret-0123456789-abcdefghijklmnop';
export const TEST_DB_NAME = 'creativity_world_test';
/** What the registration form sends: the accepted legal documents and an adult birth year (age gate). */
export const TEST_CONSENT = { termsVersion: TERMS_VERSION, birthYear: 1985 } as const;
/** Test-only invitation code and its hash (npm run invite:hash). Never used outside the tests. */
export const TEST_INVITE_CODE = 'ABCD-2345-XYZ';
export const TEST_INVITE_HASH =
  '$scrypt$v=1$ln=15,r=8,p=3$e1CuZ6uc3cc+Ou2aJa4X/g==$CIBONBbha3nFaep9a/k3isG/vybaQT2NvxMMFwqYqV4=';

/**
 * Builds the app exactly like main.ts (same configureApp), plus test-only probe routes.
 * The environment is set before AppModule is imported because ConfigModule reads it at import time.
 *
 * Safety: tests only ever run against a local (in-memory) MongoDB and the creativity_world_test database.
 */
export async function createTestApp(env: Record<string, string>): Promise<NestExpressApplication> {
  const uri = env.MONGODB_URI ?? '';
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+/.test(uri)) {
    throw new Error('Refusing to run tests against a non-local MongoDB (use mongodb-memory-server)');
  }
  // Every app gets its own temporary artwork and coloring folders (never backend/.data or a real storage path).
  const storage = {
    ARTWORK_STORAGE_PATH: mkdtempSync(path.join(tmpdir(), 'creativity-artworks-')),
    COLORING_STORAGE_PATH: mkdtempSync(path.join(tmpdir(), 'creativity-coloring-')),
  };
  Object.assign(process.env, { JWT_ACCESS_SECRET: TEST_JWT_SECRET, MONGODB_DB_NAME: TEST_DB_NAME }, storage, env);
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- must load after the env is set
  const { AppModule } = require('../src/app.module') as typeof import('../src/app.module');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { configureApp, registerNotFoundFallback } = require('../src/app.setup') as typeof import('../src/app.setup');

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers: [ProbeController, AuthProbeController],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: process.env.E2E_LOGS ? undefined : false,
  });
  configureApp(app);
  await app.init();
  registerNotFoundFallback(app);
  return app;
}
