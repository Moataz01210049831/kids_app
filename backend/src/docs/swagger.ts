import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import type { HttpSettings } from '../config/app-config';
import { basicAuthMiddleware } from '../common/middleware/basic-auth.middleware';

export const DOCS_PATH = 'docs';

/**
 * Swagger UI at <base>/docs and the OpenAPI JSON at <base>/docs-json.
 * Off in production unless SWAGGER_ENABLED=true, and then behind Basic Auth (env validation
 * guarantees the credentials exist).
 */
export function setupSwagger(app: INestApplication, settings: HttpSettings): void {
  if (!settings.swagger.enabled) return;

  if (settings.isProduction) {
    const { user, password } = settings.swagger;
    if (!user || !password) throw new Error('Swagger credentials missing');
    app.use([`/${DOCS_PATH}`, `/${DOCS_PATH}-json`, `/${DOCS_PATH}-yaml`], basicAuthMiddleware(user, password));
  }

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('عالم الإبداع API')
      .setDescription('REST API for the Creativity World kids app.')
      .setVersion('1')
      .addServer(settings.basePath || '/')
      .build(),
  );
  SwaggerModule.setup(DOCS_PATH, app, document, {
    swaggerOptions: { persistAuthorization: false },
    customSiteTitle: 'Creativity World API',
  });
}
