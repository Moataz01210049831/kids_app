import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

import type { AppConfigService } from './config/app-config';
import { validateEnv } from './config/env.validation';
import { AccountModule } from './account/account.module';
import { ArtworksModule } from './artworks/artworks.module';
import { AuthModule } from './auth/auth.module';
import { ColoringModule } from './coloring/coloring.module';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';

@Module({
  imports: [
    // Production values come from cPanel environment variables; .env is for local development only.
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
    // In-memory limits are per Node process (see docs/deployment-cpanel.md, limitations).
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: AppConfigService) => [
        {
          ttl: config.get('THROTTLE_TTL_SECONDS', { infer: true }) * 1000,
          limit: config.get('THROTTLE_LIMIT', { infer: true }),
        },
      ],
    }),
    DatabaseModule,
    HealthModule,
    AuthModule,
    ArtworksModule,
    AccountModule,
    ColoringModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
