import path from 'node:path';

import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';

import { OperatorKeyGuard } from '../artworks/operator/operator-key.guard';
import { resolveStoragePath } from '../artworks/artworks.module';
import type { AppConfigService } from '../config/app-config';
import { NodeEnv } from '../config/env.validation';

import { ColoringOperatorController } from './coloring-operator.controller';
import { ColoringController } from './coloring.controller';
import {
  ColoringTemplate,
  ColoringTemplateSchema,
  ColoringTemplateVersion,
  ColoringTemplateVersionSchema,
} from './coloring.schema';
import { ColoringService } from './coloring.service';
import { ColoringStorage, coloringProductionPathProblem, coloringStorageOverlap } from './storage/coloring-storage';

/** Where template files go. Development default: backend/.data/coloring (git-ignored). */
export function resolveColoringPath(config: AppConfigService): string {
  return config.get('COLORING_STORAGE_PATH', { infer: true }) || path.resolve(process.cwd(), '.data', 'coloring');
}

/**
 * Coloring World: the template library (server-driven: new templates need no app build or API deploy).
 * Its own collections and its own storage folder; nothing in the artwork module changes.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ColoringTemplate.name, schema: ColoringTemplateSchema },
      { name: ColoringTemplateVersion.name, schema: ColoringTemplateVersionSchema },
    ]),
  ],
  controllers: [ColoringController, ColoringOperatorController],
  providers: [
    ColoringService,
    OperatorKeyGuard,
    {
      provide: ColoringStorage,
      inject: [ConfigService],
      useFactory: async (config: AppConfigService) => {
        const storagePath = resolveColoringPath(config);
        const overlap = coloringStorageOverlap(storagePath, resolveStoragePath(config));
        if (overlap) throw new Error(overlap);
        if (config.get('NODE_ENV', { infer: true }) === NodeEnv.Production) {
          const problem = coloringProductionPathProblem(storagePath, process.cwd());
          if (problem) throw new Error(problem);
        }
        const storage = new ColoringStorage(storagePath);
        if (!(await storage.init())) {
          new Logger('ColoringStorage').error('Coloring storage folder is not writable; templates are unavailable');
        }
        return storage;
      },
    },
  ],
})
export class ColoringModule {}
