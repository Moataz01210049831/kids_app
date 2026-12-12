import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from './app.module';
import { configureApp, registerNotFoundFallback } from './app.setup';
import type { AppConfigService } from './config/app-config';

async function bootstrap(): Promise<void> {
  const production = process.env.NODE_ENV === 'production';
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: production ? ['log', 'warn', 'error', 'fatal'] : undefined,
  });
  configureApp(app);
  await app.init();
  registerNotFoundFallback(app);

  const config = app.get<AppConfigService>(ConfigService);
  const port = config.get('PORT', { infer: true });
  // cPanel/LiteSpeed may hand over a socket path instead of a TCP port.
  await app.listen(/^\d+$/.test(port) ? Number(port) : port);

  const base = config.get('API_BASE_PATH', { infer: true });
  Logger.log(
    `API listening (${config.get('NODE_ENV', { infer: true })}) on ${port}, routes under ${base}/v1`,
    'Bootstrap',
  );
}

bootstrap().catch((error: unknown) => {
  // Env validation errors name variables only, so this is safe to log.
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
