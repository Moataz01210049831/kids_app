import { Injectable, computed, inject } from '@angular/core';

import type { ParentAccount } from '../models';
import { AUTH_REPOSITORY } from '../repositories/auth.repository';
import type { AuthLoginInput, AuthRegisterInput } from '../repositories/auth.repository';
import { DEVICE_SESSION } from '../repositories/device-session';

import { removeObsoleteLocalData } from './legacy-local-data';

export type RegisterInput = AuthRegisterInput;
export type LoginInput = AuthLoginInput;

/**
 * The signed-in parent account and the device's session mode, as signals. Pages and guards use this
 * store; the work is done by the active repositories (the NestJS REST API), and every permission is
 * enforced by the server. There is no mock fallback at runtime.
 */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly auth = inject(AUTH_REPOSITORY);
  private readonly device = inject(DEVICE_SESSION);

  readonly parent = computed<ParentAccount | null>(() => {
    const user = this.auth.user();
    return user ? { name: user.displayName ?? '', email: user.email ?? '' } : null;
  });
  /** The family account is signed in on this device (in parent or child mode). */
  readonly isSignedIn = computed(() => !!this.auth.user());
  /** True until the saved session has been restored at startup. */
  readonly isRestoring = computed(() => this.auth.user() === undefined);
  readonly firstName = computed(() => this.parent()?.name.split(' ')[0] ?? '');

  readonly mode = this.device.mode;
  readonly isChildMode = computed(() => this.device.mode() === 'child');
  /** Parent mode with the parent area unlocked (the only state that allows parent-only screens). */
  readonly isParentUnlocked = computed(() => this.device.mode() === 'parent' && !this.device.parentLocked());

  /** Called once at startup (see main.ts) before the first navigation. */
  async restore(): Promise<void> {
    removeObsoleteLocalData();
    await this.auth.restore();
  }

  /** Creates the parent account on the server and signs in. Throws AuthError. */
  async register(input: RegisterInput): Promise<ParentAccount> {
    await this.auth.register(input);
    return this.parent()!;
  }

  /** Throws AuthError (e.g. invalid-credentials, too-many-requests, network). */
  async login(input: LoginInput): Promise<ParentAccount> {
    await this.auth.login(input);
    return this.parent()!;
  }

  /** Signs this device out completely (either mode, no password) and revokes the session on the server. */
  signOut(): Promise<void> {
    return this.auth.logout();
  }
}
