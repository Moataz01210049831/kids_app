import { Injectable, computed, inject, signal } from '@angular/core';

import type { ChildNotification } from '../models';

import { ChildrenStore } from './children.store';
import { readJson, writeJson } from './storage';

const STORAGE_KEY = 'children.notifications';
/** Keep the newest messages per device. */
const MAX_ITEMS = 50;

export type NewChildNotification = Omit<ChildNotification, 'id' | 'createdAt' | 'read'>;

/**
 * Messages for children (e.g. "your artwork was approved"), shown behind the bell in the child area.
 * TODO: delivered by the API (and push notifications) once it exists.
 */
@Injectable({ providedIn: 'root' })
export class NotificationsStore {
  private readonly children = inject(ChildrenStore);
  private readonly list = signal<ChildNotification[]>(readJson<ChildNotification[]>(STORAGE_KEY, []));

  /** The active child's messages, newest first. */
  readonly forActiveChild = computed(() => {
    const childId = this.children.activeChild()?.id;
    return childId ? this.list().filter((n) => n.childId === childId) : [];
  });
  readonly unreadCount = computed(() => this.forActiveChild().filter((n) => !n.read).length);

  notify(input: NewChildNotification): void {
    const item: ChildNotification = {
      ...input,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      read: false,
    };
    this.list.update((list) => [item, ...list].slice(0, MAX_ITEMS));
    this.persist();
  }

  markActiveChildRead(): void {
    const childId = this.children.activeChild()?.id;
    if (!childId) return;
    this.list.update((list) => list.map((n) => (n.childId === childId && !n.read ? { ...n, read: true } : n)));
    this.persist();
  }

  private persist(): void {
    writeJson(STORAGE_KEY, this.list());
  }
}
