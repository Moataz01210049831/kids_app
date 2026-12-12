import { Injectable, InjectionToken } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';

import type { ChildProfile } from '../models';
import type { AuthUser } from '../repositories/auth.repository';

/**
 * What survives an app restart: the rotating refresh token of the *current* mode and cached profiles
 * (for an offline start). One key holds either a parent or a child session, never both: entering child
 * mode overwrites the parent refresh token (which the server has invalidated anyway).
 */
export type StoredSession =
  | { mode: 'parent'; refreshToken: string; user: AuthUser }
  | { mode: 'child'; refreshToken: string; user: AuthUser; child: ChildProfile };

export interface TokenStorage {
  load(): Promise<StoredSession | null>;
  save(session: StoredSession): Promise<void>;
  clear(): Promise<void>;
}

export const TOKEN_STORAGE = new InjectionToken<TokenStorage>('TokenStorage', {
  providedIn: 'root',
  factory: () => (Capacitor.isNativePlatform() ? new SecureTokenStorage() : new WebTokenStorage()),
});

const KEY = 'auth.session';

export function parseStoredSession(raw: string | null): StoredSession | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<StoredSession> & { mode?: string; child?: Partial<ChildProfile> };
    if (typeof value.refreshToken !== 'string' || !value.user || typeof value.user.uid !== 'string') return null;
    // Sessions saved before child modes existed are parent sessions.
    if (value.mode === undefined || value.mode === 'parent') {
      return { mode: 'parent', refreshToken: value.refreshToken, user: value.user };
    }
    if (value.mode === 'child' && value.child && typeof value.child.id === 'string') {
      return value as StoredSession;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Android/iOS: encrypted with a key held in the Android Keystore / iOS Keychain
 * (capacitor-secure-storage-plugin, Capacitor 9).
 */
@Injectable()
export class SecureTokenStorage implements TokenStorage {
  async load(): Promise<StoredSession | null> {
    try {
      const { value } = await SecureStoragePlugin.get({ key: KEY });
      return parseStoredSession(value);
    } catch {
      return null; // Missing key throws.
    }
  }

  async save(session: StoredSession): Promise<void> {
    await SecureStoragePlugin.set({ key: KEY, value: JSON.stringify(session) });
  }

  async clear(): Promise<void> {
    try {
      await SecureStoragePlugin.remove({ key: KEY });
    } catch {
      // Already gone.
    }
  }
}

/**
 * Browser (development with `ng serve`). localStorage is readable by any script on the page, so a public
 * web release should move the refresh token to an httpOnly cookie instead.
 */
@Injectable()
export class WebTokenStorage implements TokenStorage {
  async load(): Promise<StoredSession | null> {
    try {
      return parseStoredSession(localStorage.getItem(KEY));
    } catch {
      return null;
    }
  }

  async save(session: StoredSession): Promise<void> {
    localStorage.setItem(KEY, JSON.stringify(session));
  }

  async clear(): Promise<void> {
    localStorage.removeItem(KEY);
  }
}
