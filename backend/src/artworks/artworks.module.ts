import path from 'node:path';

import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { MulterModule } from '@nestjs/platform-express';

import { ChildrenModule } from '../children/children.module';
import type { AppConfigService } from '../config/app-config';
import { NodeEnv } from '../config/env.validation';
import { UsersModule } from '../users/users.module';

import {
  ArtistBlock,
  ArtistBlockSchema,
  ArtistReport,
  ArtistReportSchema,
  Artwork,
  ArtworkHide,
  ArtworkHideSchema,
  ArtworkReaction,
  ArtworkReactionSchema,
  ArtworkReport,
  ArtworkReportSchema,
  ArtworkSchema,
  Counter,
  CounterSchema,
} from './artwork.schema';
import { ArtworksSweeper } from './artworks-sweeper.service';
import { ChildArtworksController, ParentArtworksController } from './artworks.controller';
import { ArtworksService, PROCESSING_QUEUE } from './artworks.service';
import { ExploreController, ParentBlockedArtistsController } from './explore/explore.controller';
import { ExploreService } from './explore/explore.service';
import { DEFAULT_IMAGE_LIMITS, IMAGE_LIMITS, ImageProcessor } from './images/image-processor';
import { ProcessingQueue } from './images/processing-queue';
import { SharpImageProcessor } from './images/sharp-image-processor';
import { OperatorKeyGuard } from './operator/operator-key.guard';
import { OperatorController } from './operator/operator.controller';
import { ChildPublicationController, ParentPublicationController } from './publication/publication.controller';
import { PublicationService } from './publication/publication.service';
import { ArtworkSocialService } from './social/artwork-social.service';
import { ArtworkStorage } from './storage/artwork-storage';
import { LocalDiskArtworkStorage, storagePathProblem } from './storage/local-disk-artwork-storage';

const MB = 1024 * 1024;
/** Uploads waiting for the image processor beyond this are refused with 503 + Retry-After. */
const MAX_WAITING_UPLOADS = 4;

/** Where artwork files go. Development default: backend/.data/artworks (git-ignored). */
export function resolveStoragePath(config: AppConfigService): string {
  return config.get('ARTWORK_STORAGE_PATH', { infer: true }) || path.resolve(process.cwd(), '.data', 'artworks');
}

@Module({
  imports: [
    UsersModule,
    ChildrenModule,
    MongooseModule.forFeature([
      { name: Artwork.name, schema: ArtworkSchema },
      { name: Counter.name, schema: CounterSchema },
      { name: ArtworkReaction.name, schema: ArtworkReactionSchema },
      { name: ArtworkReport.name, schema: ArtworkReportSchema },
      { name: ArtworkHide.name, schema: ArtworkHideSchema },
      { name: ArtistBlock.name, schema: ArtistBlockSchema },
      { name: ArtistReport.name, schema: ArtistReportSchema },
    ]),
    // No storage option = multer's memory storage: no temp files to clean, and the size limit stops
    // reading as soon as it is passed.
    MulterModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: AppConfigService) => ({
        limits: {
          fileSize: config.get('ARTWORK_MAX_UPLOAD_MB', { infer: true }) * MB,
          files: 1,
          fields: 8,
          parts: 9,
          fieldSize: 4 * 1024,
        },
      }),
    }),
  ],
  controllers: [
    ChildPublicationController,
    ParentPublicationController,
    ChildArtworksController,
    ParentArtworksController,
    ExploreController,
    ParentBlockedArtistsController,
    OperatorController,
  ],
  providers: [
    { provide: IMAGE_LIMITS, useValue: DEFAULT_IMAGE_LIMITS },
    { provide: ImageProcessor, useClass: SharpImageProcessor },
    {
      provide: PROCESSING_QUEUE,
      inject: [ConfigService],
      useFactory: (config: AppConfigService) =>
        new ProcessingQueue(config.get('IMAGE_PROCESSING_CONCURRENCY', { infer: true }), MAX_WAITING_UPLOADS),
    },
    {
      provide: ArtworkStorage,
      inject: [ConfigService],
      useFactory: async (config: AppConfigService) => {
        const storagePath = resolveStoragePath(config);
        if (config.get('NODE_ENV', { infer: true }) === NodeEnv.Production) {
          // A misplaced folder would lose uploads on redeploy or make them public: refuse to start.
          const problem = storagePathProblem(storagePath, process.cwd());
          if (problem) throw new Error(problem);
        }
        const storage = new LocalDiskArtworkStorage(storagePath);
        if (!(await storage.init())) {
          new Logger('ArtworkStorage').error('Artwork storage folder is not writable; uploads are disabled');
        }
        return storage;
      },
    },
    ArtworksService,
    ArtworksSweeper,
    ArtworkSocialService,
    PublicationService,
    ExploreService,
    OperatorKeyGuard,
  ],
  exports: [ArtworksService, ArtworkStorage, ArtworksSweeper, ArtworkSocialService],
})
export class ArtworksModule {}
