import { NotFoundException, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Response } from 'express';
import helmet from 'helmet';

import { AllExceptionsFilter, toErrorBody } from './common/filters/all-exceptions.filter';
import type { AppRequest } from './common/http-request';
import { basePathMiddleware } from './common/middleware/base-path.middleware';
import { requestIdMiddleware } from './common/middleware/request-id.middleware';
import { httpSettings, type AppConfigService } from './config/app-config';
import { setupSwagger } from './docs/swagger';

export const API_VERSION_PREFIX = 'v1';

/**
 * HTTP pipeline shared by main.ts and the e2e tests, so tests exercise the exact production setup.
 * Routes: <API_BASE_PATH>/v1/... (e.g. https://moatazhelwa.com/creativity-api/v1/health).
 */
export function configureApp(app: NestExpressApplication): void {
  const settings = httpSettings(app.get<AppConfigService>(ConfigService));

  // LiteSpeed sits in front of Node: trust its X-Forwarded-* headers (client IP for rate limiting).
  app.set('trust proxy', settings.trustProxy);

  // Must run first: routing below only sees prefix-free URLs.
  app.use(basePathMiddleware(settings.basePath));
  app.use(requestIdMiddleware);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));

  app.enableCors({
    // Requests without an Origin header (native apps, curl, server-to-server) are not browser CORS requests.
    origin: (origin, callback) => callback(null, !origin || settings.corsOrigins.includes(origin)),
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
    credentials: false,
    maxAge: 600,
  });

  app.useBodyParser('json', { limit: '100kb' });
  app.useBodyParser('urlencoded', { limit: '100kb', extended: false });

  app.setGlobalPrefix(API_VERSION_PREFIX);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
      // Don't echo submitted values back in error messages.
      validationError: { target: false, value: false },
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  setupSwagger(app, settings);
  app.enableShutdownHooks();
}

/**
 * Call after app.init(): answers requests that matched no route at all (outside /v1, e.g. /docs when
 * Swagger is off) with the standard JSON error instead of Express's HTML page.
 */
export function registerNotFoundFallback(app: NestExpressApplication): void {
  app.use((req: AppRequest, res: Response) => {
    const body = toErrorBody(new NotFoundException(), req);
    res.status(body.statusCode).json(body);
  });
}
