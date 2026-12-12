import { Injectable, computed, inject, signal } from '@angular/core';

import { SessionStore } from './session.store';
import { readJson, writeJson } from './storage';

const PIN_KEY = 'parent.pinHash';
/** Parent mode stays unlocked this long, then asks for the PIN again. */
const UNLOCK_MS = 15 * 60_000;
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 60_000;

export const PIN_LENGTH = 4;

export type PinCheck =
  | { ok: true }
  | { ok: false; reason: 'wrong'; attemptsLeft: number }
  | { ok: false; reason: 'locked'; retryInSeconds: number };

/**
 * Parent mode gate: a PIN is required to switch from child mode to the parent area.
 * Only a salted SHA-256 hash of the PIN is stored on the device; unlocks live in memory only.
 * TODO: verify against the API (PIN or account password) once it exists.
 */
@Injectable({ providedIn: 'root' })
export class ParentAccessStore {
  private readonly session = inject(SessionStore);

  private readonly pinHash = signal<string | null>(readJson<string | null>(PIN_KEY, null));
  private readonly unlockedAt = signal<number | null>(null);
  private failures = 0;
  private lockedUntil = 0;

  readonly hasPin = computed(() => this.pinHash() !== null);
  /** Reactive flag for the UI; route guards use isUnlockedNow() which also checks the expiry. */
  readonly unlocked = computed(() => this.unlockedAt() !== null);

  isUnlockedNow(now = Date.now()): boolean {
    const at = this.unlockedAt();
    if (at === null) return false;
    if (now - at > UNLOCK_MS) {
      this.unlockedAt.set(null);
      return false;
    }
    return true;
  }

  async createPin(pin: string): Promise<void> {
    if (!isValidPin(pin)) throw new Error('invalid-pin');
    const hash = await this.hash(pin);
    this.pinHash.set(hash);
    writeJson(PIN_KEY, hash);
    this.unlockedAt.set(Date.now());
  }

  async verify(pin: string, now = Date.now()): Promise<PinCheck> {
    if (now < this.lockedUntil) {
      return { ok: false, reason: 'locked', retryInSeconds: Math.ceil((this.lockedUntil - now) / 1000) };
    }
    if (isValidPin(pin) && (await this.hash(pin)) === this.pinHash()) {
      this.failures = 0;
      this.unlockedAt.set(now);
      return { ok: true };
    }
    this.failures += 1;
    if (this.failures >= MAX_ATTEMPTS) {
      this.failures = 0;
      this.lockedUntil = now + LOCKOUT_MS;
      return { ok: false, reason: 'locked', retryInSeconds: LOCKOUT_MS / 1000 };
    }
    return { ok: false, reason: 'wrong', attemptsLeft: MAX_ATTEMPTS - this.failures };
  }

  /** Back to child mode. */
  lock(): void {
    this.unlockedAt.set(null);
  }

  /** Forget the PIN (e.g. a different parent signs in on this device). */
  reset(): void {
    this.lock();
    this.pinHash.set(null);
    writeJson(PIN_KEY, null);
  }

  private async hash(pin: string): Promise<string> {
    const salt = this.session.parent()?.email ?? '';
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${pin}`));
    return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
  }
}

export function isValidPin(pin: string): boolean {
  return pin.length === PIN_LENGTH && /^\d+$/.test(pin);
}
