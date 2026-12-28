import { Injectable, inject, signal } from '@angular/core';

import { COLORING_REPOSITORY } from '../data/coloring.repository';
import { type ColoringModel, templateKey } from '../data/coloring.types';
import { parseColoringModel } from '../data/model-schema';
import { type CacheEntryMeta, type ColoringDb, isQuotaError } from '../storage/coloring-db';
import { ColoringDbProvider } from '../storage/coloring-db.provider';

export const MODEL_CACHE_LIMIT = { entries: 80, bytes: 8 * 1024 * 1024 };
export const PREVIEW_CACHE_LIMIT = { entries: 80, bytes: 8 * 1024 * 1024 };

/**
 * Downloaded templates on this device (`slug@version`), so coloring works offline. Least recently used
 * entries are dropped past 80 entries or 8 MB, except models that have a draft (pinned: a draft must
 * always open). Templates are the same for everyone (not personal data), so the cache is device-wide.
 */
@Injectable({ providedIn: 'root' })
export class ColoringCacheService {
  private readonly repo = inject(COLORING_REPOSITORY);
  private readonly provider = inject(ColoringDbProvider);
  /** Models available offline (for the "متاح بدون إنترنت" badge). */
  readonly offlineKeys = signal<ReadonlySet<string>>(new Set());
  private readonly previewUrls = new Map<string, string>();
  private loadedKeys = false;

  private db(): Promise<ColoringDb> {
    return this.provider.db();
  }

  async refreshOfflineKeys(): Promise<void> {
    const meta = await (await this.db()).modelMeta();
    this.offlineKeys.set(new Set(meta.map((m) => m.key)));
    this.loadedKeys = true;
  }

  async ensureOfflineKeys(): Promise<void> {
    if (!this.loadedKeys) await this.refreshOfflineKeys().catch(() => undefined);
  }

  /** The model: from the device when cached (validated again), otherwise downloaded and cached. */
  async model(slug: string, version: number): Promise<ColoringModel> {
    const db = await this.db();
    const key = templateKey(slug, version);
    const cached = await db.getModel(key).catch(() => null);
    if (cached) {
      const model = parseColoringModel(cached.model, { slug, version });
      if (model) {
        void db.touchModel(key, Date.now()).catch(() => undefined);
        return model;
      }
      await db.deleteModels([key]).catch(() => undefined);
    }
    const model = await this.repo.model(slug, version);
    await this.store(db, key, model);
    return model;
  }

  /** An object URL for the preview (cached on the device), or null when there is none / offline. */
  async previewUrl(slug: string, version: number): Promise<string | null> {
    const key = templateKey(slug, version);
    const known = this.previewUrls.get(key);
    if (known) return known;
    const db = await this.db();
    let blob = (await db.getPreview(key).catch(() => null))?.blob ?? null;
    if (!blob) {
      try {
        blob = await this.repo.preview(slug, version);
      } catch {
        return null;
      }
      try {
        await db.putPreview({ key, blob, bytes: blob.size, lastUsed: Date.now() });
        await this.evict(db, 'previews');
      } catch {
        // Not cached (device full): still shown this time.
      }
    }
    const url = URL.createObjectURL(blob);
    this.previewUrls.set(key, url);
    return url;
  }

  /** Frees space for drafts: drops every cached template that has no draft. */
  async freeSpace(): Promise<void> {
    const db = await this.db();
    const pinned = await db.draftTemplateKeys();
    const models = (await db.modelMeta()).filter((m) => !pinned.has(m.key)).map((m) => m.key);
    await db.deleteModels(models);
    await db.deletePreviews((await db.previewMeta()).map((m) => m.key));
    for (const url of this.previewUrls.values()) URL.revokeObjectURL(url);
    this.previewUrls.clear();
    await this.refreshOfflineKeys();
  }

  private async store(db: ColoringDb, key: string, model: ColoringModel): Promise<void> {
    const entry = { key, model, bytes: JSON.stringify(model).length, lastUsed: Date.now() };
    try {
      await db.putModel(entry);
    } catch (error) {
      if (!isQuotaError(error)) return;
      // Make room by dropping the other unpinned templates, then try once more; else just don't cache.
      await this.freeSpace().catch(() => undefined);
      try {
        await db.putModel(entry);
      } catch {
        return;
      }
    }
    await this.evict(db, 'models').catch(() => undefined);
    await this.refreshOfflineKeys().catch(() => undefined);
  }

  /** Least recently used first, never models with drafts. */
  private async evict(db: ColoringDb, store: 'models' | 'previews'): Promise<void> {
    const limit = store === 'models' ? MODEL_CACHE_LIMIT : PREVIEW_CACHE_LIMIT;
    const meta: CacheEntryMeta[] = store === 'models' ? await db.modelMeta() : await db.previewMeta();
    const pinned = store === 'models' ? await db.draftTemplateKeys() : new Set<string>();
    let count = meta.length;
    let bytes = meta.reduce((sum, m) => sum + m.bytes, 0);
    const drop: string[] = [];
    for (const entry of [...meta].sort((a, b) => a.lastUsed - b.lastUsed)) {
      if (count <= limit.entries && bytes <= limit.bytes) break;
      if (pinned.has(entry.key)) continue;
      drop.push(entry.key);
      count--;
      bytes -= entry.bytes;
    }
    if (store === 'models') {
      await db.deleteModels(drop);
      return;
    }
    await db.deletePreviews(drop);
    for (const key of drop) {
      const url = this.previewUrls.get(key);
      if (url) URL.revokeObjectURL(url);
      this.previewUrls.delete(key);
    }
  }
}
