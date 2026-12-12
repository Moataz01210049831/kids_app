import { Injectable, computed, signal } from '@angular/core';

import type { ChildProfile } from '../models';

import { readJson, writeJson } from './storage';

const STORAGE_KEY = 'children.profiles';
const ACTIVE_KEY = 'children.activeId';

export type NewChildInput = Omit<ChildProfile, 'id' | 'createdAt'>;

/** The parent's children, held in a signal. */
@Injectable({ providedIn: 'root' })
export class ChildrenStore {
  private readonly list = signal<ChildProfile[]>(readJson<ChildProfile[]>(STORAGE_KEY, []));

  readonly children = this.list.asReadonly();
  readonly count = computed(() => this.list().length);
  readonly hasChildren = computed(() => this.list().length > 0);

  /** The child currently using the app (picked on the profiles screen). */
  private readonly activeId = signal<string | null>(readJson<string | null>(ACTIVE_KEY, null));
  readonly activeChild = computed(() => this.list().find((c) => c.id === this.activeId()) ?? null);

  select(id: string): void {
    if (!this.list().some((c) => c.id === id)) return;
    this.activeId.set(id);
    writeJson(ACTIVE_KEY, id);
  }

  /** Nobody is using the app (e.g. after the parent signs out). */
  clearActive(): void {
    this.activeId.set(null);
    writeJson(ACTIVE_KEY, null);
  }

  /** TODO: replace with the real API call. */
  async add(input: NewChildInput): Promise<ChildProfile> {
    const child: ChildProfile = {
      ...input,
      nickname: input.nickname.trim(),
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.list.update((children) => [...children, child]);
    writeJson(STORAGE_KEY, this.list());
    return child;
  }
}
