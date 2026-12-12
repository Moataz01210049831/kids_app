import { DestroyRef, Injectable, effect, inject } from '@angular/core';
import { Router } from '@angular/router';
import { NavController } from '@ionic/angular';

import { APP_ROUTES } from '../../core/constants/app-brand';
import { DEVICE_SESSION } from '../../core/repositories/device-session';
import { SessionStore } from '../../core/state/session.store';

/** Tell the server about activity at most this often (it locks after minutes, not seconds). */
const PING_INTERVAL_MS = 60_000;
const CHECK_INTERVAL_MS = 15_000;
const INTERACTIONS = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const;

/** Screens that need an unlocked parent session. */
function isParentScreen(url: string): boolean {
  return url.startsWith('/parent/') || url.startsWith('/children/');
}

/**
 * Parent-area inactivity lock (5 minutes by default, set by the server).
 *
 * The server is the authority: it locks the parent session on its own when no parent activity reached it
 * in time, and only a password reauthentication unlocks it. This service keeps the server informed while
 * the parent is actually using the app, locks right away (server too) once the device sits idle or
 * stays in the background too long, and leaves parent screens when the parent area locks. Child mode is
 * never affected.
 */
@Injectable({ providedIn: 'root' })
export class ParentActivityService {
  private readonly session = inject(SessionStore);
  private readonly device = inject(DEVICE_SESSION);
  private readonly router = inject(Router);
  private readonly nav = inject(NavController);
  private readonly destroyRef = inject(DestroyRef);

  private lastInteraction = Date.now();
  private lastPing = 0;
  private started = false;

  constructor() {
    // A fresh unlock (login, password) starts a new idle period.
    effect(() => {
      if (this.session.isParentUnlocked()) this.lastInteraction = Date.now();
    });
    // Locked (by the timer, the server or "back to child mode"): leave parent-only screens.
    effect(() => {
      if (this.session.isParentUnlocked() || !this.session.isSignedIn()) return;
      const url = this.router.url.split(/[?#]/)[0];
      if (isParentScreen(url)) void this.nav.navigateRoot(APP_ROUTES.home, { animationDirection: 'back' });
    });
  }

  start(): void {
    if (this.started || typeof document === 'undefined') return;
    this.started = true;
    const onInteraction = () => this.onInteraction();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') this.check();
    };
    for (const type of INTERACTIONS) document.addEventListener(type, onInteraction, { passive: true, capture: true });
    document.addEventListener('visibilitychange', onVisibility);
    const timer = setInterval(() => this.check(), CHECK_INTERVAL_MS);

    this.destroyRef.onDestroy(() => {
      for (const type of INTERACTIONS) document.removeEventListener(type, onInteraction, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(timer);
    });
  }

  /** Idle for longer than the limit (also after coming back from the background): lock now. */
  check(now = Date.now()): void {
    if (!this.session.isParentUnlocked()) return;
    if (now - this.lastInteraction > this.device.idleLockSeconds() * 1000) void this.device.lockParent();
  }

  private onInteraction(now = Date.now()): void {
    if (!this.session.isParentUnlocked()) return;
    // An interaction after the limit (timer paused in the background) must not count as activity.
    if (now - this.lastInteraction > this.device.idleLockSeconds() * 1000) {
      void this.device.lockParent();
      return;
    }
    this.lastInteraction = now;
    if (now - this.lastPing >= PING_INTERVAL_MS) {
      this.lastPing = now;
      void this.device.recordParentActivity();
    }
  }
}
