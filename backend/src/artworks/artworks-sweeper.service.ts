import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';

import { ArtworksService } from './artworks.service';
import { ArtworkStorage, storagePrefix } from './storage/artwork-storage';

/** Files younger than this may belong to an upload that is still in progress. */
const GRACE_MS = 60 * 60 * 1000;
const INTERVAL_MS = 60 * 60 * 1000;

export interface SweepResult {
  tempFiles: number;
  orphanArtworks: number;
}

/**
 * Removes files that have no artwork record: temp files of crashed uploads, files whose record insert
 * failed, and files left behind when a deletion couldn't remove them. Never touches files that have a
 * record. Runs at startup and every hour while the process lives (shared hosting has no background
 * workers; LiteSpeed restarts idle apps, so startup runs are frequent).
 */
@Injectable()
export class ArtworksSweeper implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ArtworksSweeper.name);
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<SweepResult> | null = null;

  constructor(
    private readonly storage: ArtworkStorage,
    private readonly artworks: ArtworksService,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return; // tests call sweep() directly
    void this.sweepQuietly();
    this.timer = setInterval(() => void this.sweepQuietly(), INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One sweep at a time. */
  sweep(now = new Date()): Promise<SweepResult> {
    this.running ??= this.run(now).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(now: Date): Promise<SweepResult> {
    const result: SweepResult = { tempFiles: 0, orphanArtworks: 0 };
    if (!this.storage.isReady()) return result;
    const cutoff = new Date(now.getTime() - GRACE_MS);
    result.tempFiles = await this.storage.cleanTemp(cutoff);
    for await (const stored of this.storage.listArtworks()) {
      if (stored.modifiedAt >= cutoff) continue;
      if (await this.artworks.recordExists(stored)) continue;
      await this.storage.deletePrefix(storagePrefix(stored.parentId, stored.childId, stored.artworkId));
      result.orphanArtworks++;
    }
    return result;
  }

  private async sweepQuietly(): Promise<void> {
    try {
      const { tempFiles, orphanArtworks } = await this.sweep();
      if (tempFiles || orphanArtworks) {
        this.logger.log(`Removed ${tempFiles} temp file(s) and ${orphanArtworks} orphan artwork folder(s)`);
      }
    } catch (error) {
      this.logger.warn(`Artwork sweep failed: ${(error as Error).name}`);
    }
  }
}
