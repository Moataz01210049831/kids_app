import { Injectable, computed, signal } from '@angular/core';

import type { ParentAccount } from '../models';

import { readJson, writeJson } from './storage';

const STORAGE_KEY = 'session.parent';

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

/** The signed-in parent account, held in a signal. */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly account = signal<ParentAccount | null>(readJson<ParentAccount | null>(STORAGE_KEY, null));

  readonly parent = this.account.asReadonly();
  readonly isSignedIn = computed(() => this.account() !== null);
  readonly firstName = computed(() => this.account()?.name.split(' ')[0] ?? '');

  /**
   * TODO: replace with the real sign-up API call.
   * Only the name and email are kept on the device; the password is never stored.
   */
  async register(input: RegisterInput): Promise<ParentAccount> {
    const account: ParentAccount = {
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
    };
    this.account.set(account);
    writeJson(STORAGE_KEY, account);
    return account;
  }

  /**
   * TODO: replace with the real sign-in API call. The server must verify the password;
   * until then any credentials are accepted (development only).
   */
  async login(input: LoginInput): Promise<ParentAccount> {
    const email = input.email.trim().toLowerCase();
    const known = this.account();
    const account: ParentAccount = { name: known?.email === email ? known.name : '', email };
    this.account.set(account);
    writeJson(STORAGE_KEY, account);
    return account;
  }

  signOut(): void {
    this.account.set(null);
    writeJson(STORAGE_KEY, null);
  }
}
