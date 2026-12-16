import { Module } from '@nestjs/common';

import { ArtworksModule } from '../artworks/artworks.module';

import { HealthController } from './health.controller';

@Module({ imports: [ArtworksModule], controllers: [HealthController] })
export class HealthModule {}
