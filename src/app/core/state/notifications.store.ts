import { Injectable, computed, inject, signal } from '@angular/core';

import type { ChildNotification } from '../models';
import { DEVICE_SESSION } from '../repositories/device-session';

import { MyArtworksStore } from './my-artworks.store';
import { readJson, writeJson } from './storage';

/** Per child: when the bell was last opened (no message contents are stored). */
const SEEN_KEY = 'children.notificationsSeenAt';
const MAX_ITEMS = 50;

/**
 * Local notification indicators for the active child ("your artwork was shared", "not approved"...).
 * Nothing is pushed: the messages are derived on the device from the child's own artworks as the API
 * returns them, so they only update when the gallery is loaded. Only the time the bell was last opened
 * is kept on the device.
 */
@Injectable({ providedIn: 'root' })
export class NotificationsStore {
  private readonly mine = inject(MyArtworksStore);
  private readonly device = inject(DEVICE_SESSION);
  private readonly seenAt = signal<Record<string, string>>(readJson<Record<string, string>>(SEEN_KEY, {}));

  /** The active child's messages, newest first. */
  readonly forActiveChild = computed<ChildNotification[]>(() => {
    const childId = this.device.activeChild()?.id;
    if (!childId) return [];
    const seen = this.seenAt()[childId] ?? '';
    const list: ChildNotification[] = [];
    for (const art of this.mine.items()) {
      const p = art.publication;
      if (!p) continue;
      const base = { artworkId: art.id, artworkTitle: art.title };
      if (p.state === 'published' && p.publishedAt) {
        list.push({
          ...base,
          id: `${art.id}|published|${p.revision}`,
          kind: 'artwork-published',
          createdAt: p.publishedAt,
          read: false,
        });
      } else if (p.state === 'rejected' && p.decidedAt) {
        list.push({
          ...base,
          id: `${art.id}|rejected|${p.revision}`,
          kind: 'artwork-rejected',
          reason: p.rejectionReason ?? undefined,
          createdAt: p.decidedAt,
          read: false,
        });
      } else if (p.state === 'unpublished' && p.unpublishedAt) {
        list.push({
          ...base,
          id: `${art.id}|unpublished|${p.revision}`,
          kind: p.unpublishedBy === 'operator' ? 'artwork-removed' : 'artwork-unpublished',
          createdAt: p.unpublishedAt,
          read: false,
        });
      }
    }
    return list
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, MAX_ITEMS)
      .map((n) => ({ ...n, read: !!seen && n.createdAt <= seen }));
  });
  readonly unreadCount = computed(() => this.forActiveChild().filter((n) => !n.read).length);

  /** Loads the child's gallery if needed (the messages come from it). Never throws. */
  async refresh(): Promise<void> {
    if (this.device.mode() !== 'child' || !this.device.activeChild()) return;
    if (!this.mine.loaded()) await this.mine.load().catch(() => undefined);
  }

  markActiveChildRead(): void {
    const childId = this.device.activeChild()?.id;
    if (!childId) return;
    this.seenAt.update((map) => ({ ...map, [childId]: new Date().toISOString() }));
    writeJson(SEEN_KEY, this.seenAt());
  }
}
