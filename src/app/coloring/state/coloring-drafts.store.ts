import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';

import { AUTH_REPOSITORY } from '../../core/repositories/auth.repository';
import { DEVICE_SESSION } from '../../core/repositories/device-session';
import { templateKey } from '../data/coloring.types';
import { type ColoringDraft, isQuotaError } from '../storage/coloring-db';
import { ColoringDbProvider } from '../storage/coloring-db.provider';

import { ColoringCacheService } from './coloring-cache.service';

export const DRAFTS_PER_CHILD = 20;
export const DRAFT_MAX_BYTES = 1.5 * 1024 * 1024;
/** Drafts not touched for this long are removed (also covers accounts deleted from another device). */
export const DRAFT_TTL_MS = 120 * 24 * 60 * 60 * 1000;

export type DraftSaveResult = 'saved' | 'quota' | 'limit' | 'too-large' | 'no-scope';

export interface DraftInput {
  slug: string;
  version: number;
  title: string;
  fills: Record<string, string>;
  recent: string[];
  regionCount: number;
}

/**
 * The active child's drafts on this device. Drafts are only read for the current account + child (once
 * the server confirmed both: child mode), by the `owner` index, so drafts of another account or another
 * child are never listed. Nothing is uploaded: drafts stay in the app's private storage.
 */
@Injectable({ providedIn: 'root' })
export class ColoringDraftsStore {
  private readonly auth = inject(AUTH_REPOSITORY);
  private readonly device = inject(DEVICE_SESSION);
  private readonly provider = inject(ColoringDbProvider);
  private readonly cache = inject(ColoringCacheService);

  /** `uid|childId` in child mode, '' otherwise. */
  readonly owner = computed(() => {
    const uid = this.auth.user()?.uid ?? '';
    const child = this.device.mode() === 'child' ? (this.device.activeChild()?.id ?? '') : '';
    return uid && child ? `${uid}|${child}` : '';
  });
  private readonly state = signal<{ owner: string; drafts: ColoringDraft[] | null }>({ owner: '', drafts: null });
  /** Newest first. Empty while not loaded or out of child mode. */
  readonly drafts = computed(() => {
    const s = this.state();
    return s.owner === this.owner() ? (s.drafts ?? []) : [];
  });
  readonly loaded = computed(() => this.state().owner === this.owner() && this.state().drafts !== null);
  readonly persistent = this.provider.persistent;
  private ttlChecked = false;

  constructor() {
    effect(() => {
      const owner = this.owner();
      untracked(() => {
        if (this.state().owner !== owner) this.state.set({ owner, drafts: null });
      });
    });
  }

  async load(): Promise<ColoringDraft[]> {
    const owner = this.owner();
    if (!owner) return [];
    const db = await this.provider.db();
    if (!this.ttlChecked) {
      this.ttlChecked = true;
      await db.deleteDraftsBefore(Date.now() - DRAFT_TTL_MS).catch(() => 0);
    }
    const drafts = (await db.draftsOf(owner)).sort((a, b) => b.updatedAt - a.updatedAt);
    if (this.owner() === owner) this.state.set({ owner, drafts });
    return drafts;
  }

  async get(slug: string, version: number): Promise<ColoringDraft | null> {
    const owner = this.owner();
    if (!owner) return null;
    const draft = await (await this.provider.db()).getDraft(`${owner}|${templateKey(slug, version)}`);
    return draft && draft.owner === owner ? draft : null;
  }

  /**
   * Saves (or replaces) the draft of this template. On a full device it first frees the template cache
   * and tries again; it never deletes another draft by itself. The caller keeps the state in memory
   * whatever the result, so nothing is lost.
   */
  async save(input: DraftInput): Promise<DraftSaveResult> {
    const owner = this.owner();
    if (!owner) return 'no-scope';
    const [uid, childId] = owner.split('|');
    const db = await this.provider.db();
    const key = `${owner}|${templateKey(input.slug, input.version)}`;
    const existing = await db.getDraft(key).catch(() => null);
    if (!existing) {
      const count = (await db.draftsOf(owner)).length;
      if (count >= DRAFTS_PER_CHILD) return 'limit';
    }
    const now = Date.now();
    const draft: ColoringDraft = {
      key,
      owner,
      uid,
      childId,
      slug: input.slug,
      version: input.version,
      title: input.title,
      fills: input.fills,
      recent: input.recent.slice(0, 8),
      filled: Object.keys(input.fills).length,
      regionCount: input.regionCount,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    if (JSON.stringify(draft).length > DRAFT_MAX_BYTES) return 'too-large';
    try {
      await db.putDraft(draft);
    } catch (error) {
      if (!isQuotaError(error)) throw error;
      await this.cache.freeSpace().catch(() => undefined);
      try {
        await db.putDraft(draft);
      } catch (retry) {
        if (isQuotaError(retry)) return 'quota';
        throw retry;
      }
    }
    this.upsert(owner, draft);
    return 'saved';
  }

  async remove(slug: string, version: number): Promise<void> {
    const owner = this.owner();
    if (!owner) return;
    const key = `${owner}|${templateKey(slug, version)}`;
    await (await this.provider.db()).deleteDraft(key);
    if (this.state().owner === owner) {
      this.state.update((s) => ({ ...s, drafts: (s.drafts ?? []).filter((d) => d.key !== key) }));
    }
  }

  // ---------- clean-up (sign-out option, settings, deletions) ----------

  /** The signed-in account's drafts on this device, all children (settings, sign-out option). */
  clearForCurrentAccount(): Promise<number> {
    return this.clearForUser(this.auth.user()?.uid ?? '');
  }

  /** Every draft of an account on this device. */
  async clearForUser(uid: string): Promise<number> {
    if (!uid) return 0;
    const count = await (await this.provider.db()).deleteDraftsOfUser(uid);
    if (this.state().owner.startsWith(`${uid}|`)) this.state.update((s) => ({ ...s, drafts: [] }));
    return count;
  }

  /** Drafts of one child (the child profile was deleted). */
  async clearChild(uid: string, childId: string): Promise<void> {
    if (!uid || !childId) return;
    const db = await this.provider.db();
    const owner = `${uid}|${childId}`;
    for (const draft of await db.draftsOf(owner)) await db.deleteDraft(draft.key);
    if (this.state().owner === owner) this.state.update((s) => ({ ...s, drafts: [] }));
  }

  /** After the full child list loaded from the server: drafts of children that no longer exist go. */
  async pruneChildren(uid: string, existingChildIds: readonly string[]): Promise<void> {
    if (!uid) return;
    const keep = new Set(existingChildIds);
    const db = await this.provider.db();
    for (const childId of await db.draftChildrenOf(uid)) {
      if (!keep.has(childId)) await this.clearChild(uid, childId);
    }
  }

  /** Updates the loaded list (a list not loaded yet is read in full by the next load()). */
  private upsert(owner: string, draft: ColoringDraft): void {
    if (this.state().owner !== owner || this.state().drafts === null) return;
    this.state.update((s) => ({
      owner,
      drafts: [draft, ...(s.drafts ?? []).filter((d) => d.key !== draft.key)],
    }));
  }
}
