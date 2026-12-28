import type { ColoringModel, ColoringTemplateSummary } from '../data/coloring.types';

/** A downloaded template version (device-wide: templates are not personal data). */
export interface CachedModel {
  key: string;
  model: ColoringModel;
  bytes: number;
  lastUsed: number;
}

export interface CachedPreview {
  key: string;
  blob: Blob;
  bytes: number;
  lastUsed: number;
}

export interface CacheEntryMeta {
  key: string;
  bytes: number;
  lastUsed: number;
}

/** The last library list seen for one filter, for offline display. */
export interface LibrarySnapshot {
  key: string;
  items: ColoringTemplateSummary[];
  savedAt: number;
}

/**
 * A child's unfinished coloring on this device. Key: `uid|childId|slug@version`; `owner` = `uid|childId`
 * is the only index drafts are listed by, so one account's or one child's drafts are never read in another.
 */
export interface ColoringDraft {
  key: string;
  owner: string;
  uid: string;
  childId: string;
  slug: string;
  version: number;
  title: string;
  /** regionId → #rrggbb */
  fills: Record<string, string>;
  /** The child's recent colors in this drawing (newest first). */
  recent: string[];
  filled: number;
  regionCount: number;
  createdAt: number;
  updatedAt: number;
}

/** The device ran out of storage space for this write. */
export class ColoringQuotaError extends Error {
  constructor() {
    super('quota');
    this.name = 'ColoringQuotaError';
  }
}

export interface ColoringDb {
  /** false = in-memory only (IndexedDB unavailable): nothing survives closing the app. */
  readonly persistent: boolean;

  getModel(key: string): Promise<CachedModel | null>;
  putModel(entry: CachedModel): Promise<void>;
  touchModel(key: string, at: number): Promise<void>;
  modelMeta(): Promise<CacheEntryMeta[]>;
  deleteModels(keys: string[]): Promise<void>;

  getPreview(key: string): Promise<CachedPreview | null>;
  putPreview(entry: CachedPreview): Promise<void>;
  previewMeta(): Promise<CacheEntryMeta[]>;
  deletePreviews(keys: string[]): Promise<void>;

  getLibrary(key: string): Promise<LibrarySnapshot | null>;
  putLibrary(snapshot: LibrarySnapshot): Promise<void>;

  getDraft(key: string): Promise<ColoringDraft | null>;
  putDraft(draft: ColoringDraft): Promise<void>;
  deleteDraft(key: string): Promise<void>;
  /** Drafts of one child of one account (index `owner`). */
  draftsOf(owner: string): Promise<ColoringDraft[]>;
  /** Removes every draft of an account (index `uid`), e.g. after account deletion. Returns the count. */
  deleteDraftsOfUser(uid: string): Promise<number>;
  /** Removes drafts not touched since `before` (any account). Returns the count. */
  deleteDraftsBefore(before: number): Promise<number>;
  /** `slug@version` of every draft on the device (those models are pinned in the cache). */
  draftTemplateKeys(): Promise<Set<string>>;
  /** childIds of an account that have drafts (to remove drafts of children deleted elsewhere). */
  draftChildrenOf(uid: string): Promise<Set<string>>;
}

export function isQuotaError(error: unknown): boolean {
  if (error instanceof ColoringQuotaError) return true;
  const name = (error as { name?: string } | null)?.name;
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

// ---------- in memory (tests, and devices without IndexedDB) ----------

export class MemoryColoringDb implements ColoringDb {
  readonly persistent: boolean = false;
  private readonly models = new Map<string, CachedModel>();
  private readonly previews = new Map<string, CachedPreview>();
  private readonly libraries = new Map<string, LibrarySnapshot>();
  private readonly drafts = new Map<string, ColoringDraft>();
  /** Tests: make the next writes fail as if the device were full. */
  failWrites = 0;

  private check(): void {
    if (this.failWrites > 0) {
      this.failWrites--;
      throw new ColoringQuotaError();
    }
  }

  async getModel(key: string): Promise<CachedModel | null> {
    return structuredClone(this.models.get(key) ?? null);
  }
  async putModel(entry: CachedModel): Promise<void> {
    this.check();
    this.models.set(entry.key, structuredClone(entry));
  }
  async touchModel(key: string, at: number): Promise<void> {
    const entry = this.models.get(key);
    if (entry) entry.lastUsed = at;
  }
  async modelMeta(): Promise<CacheEntryMeta[]> {
    return [...this.models.values()].map(({ key, bytes, lastUsed }) => ({ key, bytes, lastUsed }));
  }
  async deleteModels(keys: string[]): Promise<void> {
    for (const key of keys) this.models.delete(key);
  }

  async getPreview(key: string): Promise<CachedPreview | null> {
    return this.previews.get(key) ?? null;
  }
  async putPreview(entry: CachedPreview): Promise<void> {
    this.check();
    this.previews.set(entry.key, entry);
  }
  async previewMeta(): Promise<CacheEntryMeta[]> {
    return [...this.previews.values()].map(({ key, bytes, lastUsed }) => ({ key, bytes, lastUsed }));
  }
  async deletePreviews(keys: string[]): Promise<void> {
    for (const key of keys) this.previews.delete(key);
  }

  async getLibrary(key: string): Promise<LibrarySnapshot | null> {
    return structuredClone(this.libraries.get(key) ?? null);
  }
  async putLibrary(snapshot: LibrarySnapshot): Promise<void> {
    this.check();
    this.libraries.set(snapshot.key, structuredClone(snapshot));
  }

  async getDraft(key: string): Promise<ColoringDraft | null> {
    return structuredClone(this.drafts.get(key) ?? null);
  }
  async putDraft(draft: ColoringDraft): Promise<void> {
    this.check();
    this.drafts.set(draft.key, structuredClone(draft));
  }
  async deleteDraft(key: string): Promise<void> {
    this.drafts.delete(key);
  }
  async draftsOf(owner: string): Promise<ColoringDraft[]> {
    return [...this.drafts.values()].filter((d) => d.owner === owner).map((d) => structuredClone(d));
  }
  async deleteDraftsOfUser(uid: string): Promise<number> {
    let n = 0;
    for (const [key, draft] of this.drafts) {
      if (draft.uid === uid) {
        this.drafts.delete(key);
        n++;
      }
    }
    return n;
  }
  async deleteDraftsBefore(before: number): Promise<number> {
    let n = 0;
    for (const [key, draft] of this.drafts) {
      if (draft.updatedAt < before) {
        this.drafts.delete(key);
        n++;
      }
    }
    return n;
  }
  async draftTemplateKeys(): Promise<Set<string>> {
    return new Set([...this.drafts.values()].map((d) => `${d.slug}@${d.version}`));
  }
  async draftChildrenOf(uid: string): Promise<Set<string>> {
    return new Set([...this.drafts.values()].filter((d) => d.uid === uid).map((d) => d.childId));
  }
}

// ---------- IndexedDB (the app's private storage on the device) ----------

const DB_NAME = 'coloring-world';
const DB_VERSION = 1;

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('aborted'));
  });
}

export class IndexedColoringDb implements ColoringDb {
  readonly persistent: boolean = true;

  private constructor(private readonly db: IDBDatabase) {}

  static async open(factory: IDBFactory = indexedDB): Promise<IndexedColoringDb> {
    const request = factory.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('models')) db.createObjectStore('models', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('previews')) db.createObjectStore('previews', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('library')) db.createObjectStore('library', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('drafts')) {
        const drafts = db.createObjectStore('drafts', { keyPath: 'key' });
        drafts.createIndex('owner', 'owner');
        drafts.createIndex('uid', 'uid');
        drafts.createIndex('updatedAt', 'updatedAt');
      }
    };
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('blocked'));
    });
    return new IndexedColoringDb(db);
  }

  private async get<T>(store: string, key: string): Promise<T | null> {
    const tx = this.db.transaction(store, 'readonly');
    return ((await promisify(tx.objectStore(store).get(key))) as T | undefined) ?? null;
  }

  private async put(store: string, value: unknown): Promise<void> {
    try {
      const tx = this.db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value);
      await done(tx);
    } catch (error) {
      throw isQuotaError(error) ? new ColoringQuotaError() : error;
    }
  }

  private async deleteKeys(store: string, keys: string[]): Promise<void> {
    if (!keys.length) return;
    const tx = this.db.transaction(store, 'readwrite');
    for (const key of keys) tx.objectStore(store).delete(key);
    await done(tx);
  }

  private async meta(store: string): Promise<CacheEntryMeta[]> {
    const tx = this.db.transaction(store, 'readonly');
    const out: CacheEntryMeta[] = [];
    await new Promise<void>((resolve, reject) => {
      const cursor = tx.objectStore(store).openCursor();
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (!c) return resolve();
        const { key, bytes, lastUsed } = c.value as CacheEntryMeta;
        out.push({ key, bytes, lastUsed });
        c.continue();
      };
      cursor.onerror = () => reject(cursor.error);
    });
    return out;
  }

  getModel(key: string): Promise<CachedModel | null> {
    return this.get<CachedModel>('models', key);
  }
  putModel(entry: CachedModel): Promise<void> {
    return this.put('models', entry);
  }
  async touchModel(key: string, at: number): Promise<void> {
    const tx = this.db.transaction('models', 'readwrite');
    const store = tx.objectStore('models');
    const entry = (await promisify(store.get(key))) as CachedModel | undefined;
    if (entry) store.put({ ...entry, lastUsed: at });
    await done(tx);
  }
  modelMeta(): Promise<CacheEntryMeta[]> {
    return this.meta('models');
  }
  deleteModels(keys: string[]): Promise<void> {
    return this.deleteKeys('models', keys);
  }

  getPreview(key: string): Promise<CachedPreview | null> {
    return this.get<CachedPreview>('previews', key);
  }
  putPreview(entry: CachedPreview): Promise<void> {
    return this.put('previews', entry);
  }
  previewMeta(): Promise<CacheEntryMeta[]> {
    return this.meta('previews');
  }
  deletePreviews(keys: string[]): Promise<void> {
    return this.deleteKeys('previews', keys);
  }

  getLibrary(key: string): Promise<LibrarySnapshot | null> {
    return this.get<LibrarySnapshot>('library', key);
  }
  putLibrary(snapshot: LibrarySnapshot): Promise<void> {
    return this.put('library', snapshot);
  }

  getDraft(key: string): Promise<ColoringDraft | null> {
    return this.get<ColoringDraft>('drafts', key);
  }
  putDraft(draft: ColoringDraft): Promise<void> {
    return this.put('drafts', draft);
  }
  deleteDraft(key: string): Promise<void> {
    return this.deleteKeys('drafts', [key]);
  }
  async draftsOf(owner: string): Promise<ColoringDraft[]> {
    const tx = this.db.transaction('drafts', 'readonly');
    return (await promisify(tx.objectStore('drafts').index('owner').getAll(owner))) as ColoringDraft[];
  }
  async deleteDraftsOfUser(uid: string): Promise<number> {
    const tx = this.db.transaction('drafts', 'readwrite');
    const keys = (await promisify(tx.objectStore('drafts').index('uid').getAllKeys(uid))) as string[];
    for (const key of keys) tx.objectStore('drafts').delete(key);
    await done(tx);
    return keys.length;
  }
  async deleteDraftsBefore(before: number): Promise<number> {
    const tx = this.db.transaction('drafts', 'readwrite');
    const keys = (await promisify(
      tx.objectStore('drafts').index('updatedAt').getAllKeys(IDBKeyRange.upperBound(before, true)),
    )) as string[];
    for (const key of keys) tx.objectStore('drafts').delete(key);
    await done(tx);
    return keys.length;
  }
  async draftTemplateKeys(): Promise<Set<string>> {
    const tx = this.db.transaction('drafts', 'readonly');
    const all = (await promisify(tx.objectStore('drafts').getAll())) as ColoringDraft[];
    return new Set(all.map((d) => `${d.slug}@${d.version}`));
  }
  async draftChildrenOf(uid: string): Promise<Set<string>> {
    const tx = this.db.transaction('drafts', 'readonly');
    const all = (await promisify(tx.objectStore('drafts').index('uid').getAll(uid))) as ColoringDraft[];
    return new Set(all.map((d) => d.childId));
  }
}
