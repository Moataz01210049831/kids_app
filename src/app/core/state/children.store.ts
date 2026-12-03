import { Injectable, computed, signal } from '@angular/core';

import type { ChildProfile } from '../models';

import { readJson, writeJson } from './storage';

const STORAGE_KEY = 'children.profiles';

export type NewChildInput = Omit<ChildProfile, 'id' | 'createdAt'>;

/** The parent's children, held in a signal. */
@Injectable({ providedIn: 'root' })
export class ChildrenStore {
  private readonly list = signal<ChildProfile[]>(readJson<ChildProfile[]>(STORAGE_KEY, []));

  readonly children = this.list.asReadonly();
  readonly count = computed(() => this.list().length);
  readonly hasChildren = computed(() => this.list().length > 0);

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
