/**
 * Artwork maintenance, run by hand or from a cPanel Cron Job (npm run artworks:reconcile):
 * 1. removes orphan files (no record) and old temp files, like the hourly sweeper;
 * 2. recomputes every usage counter (child, account, whole storage) from the artwork records;
 * 3. reports records whose files are missing (after a partial restore). It never deletes records.
 *
 * Uses the same environment as the API (cPanel variables, or backend/.env locally).
 */
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { AppModule } from '../app.module';

import { ArtworksSweeper } from './artworks-sweeper.service';
import { ArtworksService } from './artworks.service';

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const swept = await app.get(ArtworksSweeper).sweep();
    const counters = await app.get(ArtworksService).reconcileCounters();
    // Counts only: no ids of people, no paths.
    console.log(JSON.stringify({ ...swept, ...counters }));
  } finally {
    await app.close();
  }
}

main().catch((error: Error) => {
  new Logger('ArtworksReconcile').error(`Failed: ${error.name}: ${error.message.split('\n')[0]}`);
  process.exit(1);
});
