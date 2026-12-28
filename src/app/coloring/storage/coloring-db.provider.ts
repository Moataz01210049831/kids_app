import { Injectable, InjectionToken, inject, signal } from '@angular/core';

import { detectColoringFeatures } from '../support/feature-detect';

import { type ColoringDb, IndexedColoringDb, MemoryColoringDb } from './coloring-db';

/** Opens the device database; tests provide a MemoryColoringDb instead. */
export const COLORING_DB_FACTORY = new InjectionToken<() => Promise<ColoringDb>>('ColoringDbFactory', {
  providedIn: 'root',
  factory: () => async () => {
    if (!detectColoringFeatures().indexedDb) return new MemoryColoringDb();
    try {
      return await IndexedColoringDb.open();
    } catch {
      // Private mode, storage disabled, blocked upgrade...: drafts stay in memory (the app says so).
      return new MemoryColoringDb();
    }
  },
});

/** One database per app run, opened on first use. */
@Injectable({ providedIn: 'root' })
export class ColoringDbProvider {
  private readonly factory = inject(COLORING_DB_FACTORY);
  private opening: Promise<ColoringDb> | null = null;
  /** false when drafts can only be kept in memory (shown as a notice). */
  readonly persistent = signal(true);

  db(): Promise<ColoringDb> {
    this.opening ??= this.factory().then((db) => {
      this.persistent.set(db.persistent);
      return db;
    });
    return this.opening;
  }
}
