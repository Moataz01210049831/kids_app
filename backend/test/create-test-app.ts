import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';

import { ProbeController } from './probe.controller';

/**
 * Builds the app exactly like main.ts (same configureApp), plus test-only probe routes.
 * The environment is set before AppModule is imported because ConfigModule reads it at import time.
 */
export async function createTestApp(env: Record<string, string>): Promise<NestExpressApplication> {
  Object.assign(process.env, env);
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- must load after the env is set
  const { AppModule } = require('../src/app.module') as typeof import('../src/app.module');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { configureApp, registerNotFoundFallback } = require('../src/app.setup') as typeof import('../src/app.setup');

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers: [ProbeController],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  configureApp(app);
  await app.init();
  registerNotFoundFallback(app);
  return app;
}
