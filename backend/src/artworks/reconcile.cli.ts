/**
 * Artwork maintenance, run by hand or from a cPanel Cron Job (npm run artworks:reconcile):
 * 1. removes orphan files (no record) and old temp files, like the hourly sweeper;
 * 2. recomputes every usage counter (child, account, whole storage) from the artwork records;
 * 3. reports records whose files are missing (after a partial restore). It never deletes records;
 * 4. repairs the artworks' copy of their child's status (childActive);
 * 0. finishes account deletions that were interrupted;
 * 5. removes reactions, reports and hides of deleted artworks or children, and recounts reactions
 *    from the artwork_reactions collection (the source of truth). Safe while the API is running.
 *
 * Uses the same environment as the API (cPanel variables, or backend/.env locally).
 */
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { AccountDeletionService } from '../account/account-deletion.service';
import { AppModule } from '../app.module';

import { ArtworksSweeper } from './artworks-sweeper.service';
import { ArtworksService } from './artworks.service';
import { ArtworkSocialService } from './social/artwork-social.service';

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    // Account deletions that were interrupted (crash, restart) are finished first.
    const accountsDeleted = await app.get(AccountDeletionService).finishPending();
    const swept = await app.get(ArtworksSweeper).sweep();
    const artworks = app.get(ArtworksService);
    const counters = await artworks.reconcileCounters();
    const childActiveRepaired = await artworks.syncChildActive();
    const social = await app.get(ArtworkSocialService).reconcile();
    // Counts only: no ids of people, no paths.
    console.log(JSON.stringify({ accountsDeleted, ...swept, ...counters, childActiveRepaired, ...social }));
  } finally {
    await app.close();
  }
}

main().catch((error: Error) => {
  new Logger('ArtworksReconcile').error(`Failed: ${error.name}: ${error.message.split('\n')[0]}`);
  process.exit(1);
});
