import { Injectable, computed, inject } from '@angular/core';

import type { ArtworkAudience } from '../repositories/artwork.repository';
import { AUTH_REPOSITORY } from '../repositories/auth.repository';
import { DEVICE_SESSION } from '../repositories/device-session';

/**
 * Who artwork data belongs to right now: account + session mode + active child. Every artwork cache
 * (lists, images, uploads) is tied to this scope and dropped the moment it changes, so one child's,
 * one mode's or one account's artworks never show up in another.
 */
@Injectable({ providedIn: 'root' })
export class ArtworkSession {
  private readonly auth = inject(AUTH_REPOSITORY);
  private readonly device = inject(DEVICE_SESSION);

  readonly audience = computed<ArtworkAudience | null>(() => {
    const mode = this.device.mode();
    if (mode === 'child') return this.device.activeChild() ? 'child' : null;
    return mode === 'parent' ? 'parent' : null;
  });

  readonly scope = computed(() => {
    const uid = this.auth.user()?.uid ?? '';
    const audience = this.audience();
    if (!uid || !audience) return '';
    return audience === 'child' ? `${uid}|child|${this.device.activeChild()?.id ?? ''}` : `${uid}|parent`;
  });
}
