import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';

import { ColoringDraftsStore } from '../../coloring/state/coloring-drafts.store';
import type { ChildProfile, ChildProfileInput, ChildSummary } from '../models';
import { AUTH_REPOSITORY } from '../repositories/auth.repository';
import { CHILDREN_REPOSITORY } from '../repositories/children.repository';
import { DEVICE_SESSION } from '../repositories/device-session';

interface ScopedLists {
  /** Account + mode the lists belong to. */
  scope: string;
  /** null = not loaded for this scope. */
  profiles: ChildSummary[] | null;
  children: ChildProfile[] | null;
}

/**
 * The parent's child profiles, from the backend (the source of truth; nothing is kept on the device).
 *
 * - `profiles`: the "who is using the app?" picker (parent's active children, or the siblings in child
 *   mode). Never contains dates of birth.
 * - `children`: the parent's full list with dates of birth; only loaded while the parent area is unlocked.
 * - `activeChild`: the child of the current child-mode session (decided by the server).
 *
 * Lists are tied to the account and the session mode they were loaded for: the moment either changes
 * they read as empty (and are dropped), so one account's or one mode's data is never shown in another.
 */
@Injectable({ providedIn: 'root' })
export class ChildrenStore {
  private readonly repo = inject(CHILDREN_REPOSITORY);
  private readonly session = inject(DEVICE_SESSION);
  private readonly auth = inject(AUTH_REPOSITORY);
  private readonly coloringDrafts = inject(ColoringDraftsStore);

  private readonly scope = computed(() => `${this.auth.user()?.uid ?? ''}|${this.session.mode() ?? ''}`);
  private readonly lists = signal<ScopedLists>({ scope: '', profiles: null, children: null });
  private readonly current = computed(() => {
    const lists = this.lists();
    return lists.scope === this.scope() ? lists : null;
  });
  private readonly loadingCount = signal(0);

  readonly profiles = computed(() => this.current()?.profiles ?? []);
  readonly children = computed(() => this.current()?.children ?? []);
  readonly count = computed(() => this.profiles().length);
  readonly hasChildren = computed(() => this.profiles().length > 0);
  readonly hasLoadedProfiles = computed(() => (this.current()?.profiles ?? null) !== null);
  readonly hasLoadedChildren = computed(() => (this.current()?.children ?? null) !== null);
  readonly loading = computed(() => this.loadingCount() > 0);
  readonly activeChild = this.session.activeChild;

  constructor() {
    // Drop the previous account's / mode's data from memory as soon as the scope changes.
    effect(() => {
      const scope = this.scope();
      untracked(() => {
        if (this.lists().scope !== scope) this.lists.set({ scope, profiles: null, children: null });
      });
    });
    // The parent area (dashboard, reviews, reports) works with the full list: load it once unlocked.
    effect(() => {
      const unlocked = this.session.mode() === 'parent' && !this.session.parentLocked();
      if (!unlocked || this.hasLoadedChildren()) return;
      untracked(() => void this.loadChildren().catch(() => undefined));
    });
  }

  /** The picker list for the current mode. Throws ChildrenError. */
  async loadProfiles(): Promise<ChildSummary[]> {
    const mode = this.session.mode();
    if (!mode) return [];
    const loaded = await this.track(() => (mode === 'child' ? this.repo.siblings() : this.repo.profiles()));
    if (!loaded) return this.profiles();
    this.write(loaded.scope, { profiles: loaded.value });
    return loaded.value;
  }

  /** Loads the picker list once per scope (guards, login). Never throws: an error leaves it unloaded. */
  async ensureProfiles(): Promise<void> {
    if (this.hasLoadedProfiles()) return;
    try {
      await this.loadProfiles();
    } catch {
      // Shown by the page that needs it.
    }
  }

  /** Parent area (unlocked): every profile with its date of birth. Throws ChildrenError. */
  async loadChildren(): Promise<ChildProfile[]> {
    if (this.session.mode() !== 'parent') return [];
    const loaded = await this.track(() => this.repo.list());
    if (!loaded) return this.children();
    // The full list (active and paused): drafts of children deleted elsewhere leave this device.
    const uid = this.auth.user()?.uid ?? '';
    void this.coloringDrafts
      .pruneChildren(
        uid,
        loaded.value.map((c) => c.id),
      )
      .catch(() => undefined);
    this.write(loaded.scope, {
      children: loaded.value,
      profiles: loaded.value.filter((c) => c.status === 'active').map(toSummary),
    });
    return loaded.value;
  }

  find(id: string): ChildProfile | null {
    return this.children().find((c) => c.id === id) ?? null;
  }

  async add(input: ChildProfileInput): Promise<ChildProfile> {
    const scope = this.scope();
    const child = await this.repo.create(input);
    this.upsert(scope, child);
    return child;
  }

  async update(id: string, changes: Partial<ChildProfileInput>): Promise<ChildProfile> {
    const scope = this.scope();
    const child = await this.repo.update(id, changes);
    this.upsert(scope, child);
    return child;
  }

  async setActive(id: string, active: boolean): Promise<ChildProfile> {
    const scope = this.scope();
    const child = await this.repo.setActive(id, active);
    this.upsert(scope, child);
    return child;
  }

  async remove(id: string): Promise<void> {
    const scope = this.scope();
    await this.repo.remove(id);
    void this.coloringDrafts.clearChild(this.auth.user()?.uid ?? '', id).catch(() => undefined);
    if (scope !== this.scope()) return;
    this.write(scope, {
      children: this.current()?.children?.filter((c) => c.id !== id) ?? null,
      profiles: this.current()?.profiles?.filter((c) => c.id !== id) ?? null,
    });
  }

  /**
   * "Who is using the app?": starts the child's session (parent mode) or switches to a sibling (child
   * mode). The server decides; throws AuthError.
   */
  async select(id: string): Promise<void> {
    if (this.session.mode() === 'child') await this.session.switchChild(id);
    else await this.session.enterChild(id);
  }

  private upsert(scope: string, child: ChildProfile): void {
    if (scope !== this.scope()) return;
    const children = this.current()?.children ?? [];
    const profiles = this.current()?.profiles ?? [];
    const nextChildren = children.some((c) => c.id === child.id)
      ? children.map((c) => (c.id === child.id ? child : c))
      : [...children, child];
    let nextProfiles = profiles.filter((c) => c.id !== child.id);
    if (child.status === 'active') {
      const index = profiles.findIndex((c) => c.id === child.id);
      nextProfiles =
        index < 0 ? [...profiles, toSummary(child)] : profiles.map((c) => (c.id === child.id ? toSummary(child) : c));
    }
    this.write(scope, { children: nextChildren, profiles: nextProfiles });
  }

  private write(scope: string, patch: Partial<Omit<ScopedLists, 'scope'>>): void {
    this.lists.update((lists) =>
      lists.scope === scope ? { ...lists, ...patch } : { scope, profiles: null, children: null, ...patch },
    );
  }

  /** Runs a load; null if the account or mode changed before it finished (the answer is dropped). */
  private async track<T>(load: () => Promise<T>): Promise<{ scope: string; value: T } | null> {
    const scope = this.scope();
    this.loadingCount.update((n) => n + 1);
    try {
      const value = await load();
      return scope === this.scope() ? { scope, value } : null;
    } finally {
      this.loadingCount.update((n) => Math.max(0, n - 1));
    }
  }
}

function toSummary(child: ChildProfile): ChildSummary {
  return { id: child.id, nickname: child.nickname, age: child.age, ageGroup: child.ageGroup, avatarId: child.avatarId };
}
