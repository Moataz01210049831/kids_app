import { Injectable, computed, inject, signal, type Provider } from '@angular/core';

import { ageFromDateOfBirth, ageGroupForAge } from '../children/age';
import { LEGAL_VERSION } from '../legal/legal-documents.generated';
import type { ChildProfile, ChildProfileInput, ChildSummary } from '../models';
import { AUTH_REPOSITORY, AuthError } from '../repositories/auth.repository';
import type {
  AcceptTermsInput,
  AuthLoginInput,
  AuthRegisterInput,
  AuthRepository,
  AuthUser,
  ResetPasswordInput,
} from '../repositories/auth.repository';
import { CHILDREN_REPOSITORY, ChildrenError, type ChildrenRepository } from '../repositories/children.repository';
import { DEVICE_SESSION, type DeviceSession, type SessionMode } from '../repositories/device-session';

/**
 * In-memory children backend for unit tests only (registered in src/test-providers.ts).
 * The app itself never uses it: there is no mock fallback at runtime.
 */
@Injectable()
export class MockChildrenRepository implements ChildrenRepository {
  private readonly items = new Map<string, ChildProfile>();
  private nextId = 1;

  get(id: string): ChildProfile | undefined {
    return this.items.get(id);
  }

  async list(): Promise<ChildProfile[]> {
    return [...this.items.values()];
  }

  async profiles(): Promise<ChildSummary[]> {
    return [...this.items.values()].filter((c) => c.status === 'active').map(summary);
  }

  siblings(): Promise<ChildSummary[]> {
    return this.profiles();
  }

  async create(input: ChildProfileInput): Promise<ChildProfile> {
    const child = build(`c${this.nextId++}`, input, 'active');
    this.items.set(child.id, child);
    return child;
  }

  async update(id: string, changes: Partial<ChildProfileInput>): Promise<ChildProfile> {
    const current = this.require(id);
    const child = build(id, { ...toInput(current), ...changes }, current.status);
    this.items.set(id, child);
    return child;
  }

  async setActive(id: string, active: boolean): Promise<ChildProfile> {
    const child = { ...this.require(id), status: active ? 'active' : 'inactive' } as ChildProfile;
    this.items.set(id, child);
    return child;
  }

  async remove(id: string): Promise<void> {
    this.require(id);
    this.items.delete(id);
  }

  private require(id: string): ChildProfile {
    const child = this.items.get(id);
    if (!child) throw new ChildrenError('not-found');
    return child;
  }
}

/**
 * In-memory AuthRepository + DeviceSession for unit tests only (registered in src/test-providers.ts).
 * Mirrors the server rules that matter to the app: child mode needs an active child, the password is
 * required to leave child mode or unlock the parent area.
 */
@Injectable()
export class MockAuthRepository implements AuthRepository, DeviceSession {
  private readonly childrenRepo = inject(MockChildrenRepository);
  private readonly accounts = new Map<string, { user: AuthUser; password: string }>();
  private readonly state = signal<
    { mode: SessionMode; user: AuthUser; locked: boolean; child: ChildProfile | null } | null | undefined
  >(undefined);

  readonly user = computed(() => {
    const s = this.state();
    return s === undefined ? undefined : (s?.user ?? null);
  });
  readonly mode = computed(() => {
    const s = this.state();
    return s === undefined ? undefined : (s?.mode ?? null);
  });
  readonly activeChild = computed(() => this.state()?.child ?? null);
  readonly parentLocked = computed(() => this.state()?.mode === 'parent' && this.state()!.locked);
  readonly idleLockSeconds = signal(300).asReadonly();

  async restore(): Promise<void> {
    if (this.state() === undefined) this.state.set(null);
  }

  async register(input: AuthRegisterInput): Promise<AuthUser> {
    const email = input.email.trim().toLowerCase();
    if (this.accounts.has(email)) throw new AuthError('email-in-use');
    const user: AuthUser = {
      uid: `u${this.accounts.size + 1}`,
      email,
      displayName: input.name.trim(),
      emailVerified: false,
      termsAccepted: true,
      adultConfirmed: true,
    };
    if (input.termsVersion !== LEGAL_VERSION) throw new AuthError('terms-outdated');
    if (new Date().getFullYear() - input.birthYear < 18) throw new AuthError('adult-required');
    this.accounts.set(email, { user, password: input.password });
    this.state.set({ mode: 'parent', user, locked: false, child: null });
    return user;
  }

  async login(input: AuthLoginInput): Promise<AuthUser> {
    const account = this.accounts.get(input.email.trim().toLowerCase());
    if (!account || account.password !== input.password) throw new AuthError('invalid-credentials');
    this.state.set({ mode: 'parent', user: account.user, locked: false, child: null });
    return account.user;
  }

  async logout(): Promise<void> {
    this.state.set(null);
  }

  async acceptTerms(input: AcceptTermsInput): Promise<AuthUser> {
    const s = this.require('parent');
    if (s.locked) throw new AuthError('session-expired');
    if (input.termsVersion !== LEGAL_VERSION) throw new AuthError('terms-outdated');
    if (!s.user.adultConfirmed) {
      if (input.birthYear === undefined) throw new AuthError('invalid-input');
      if (new Date().getFullYear() - input.birthYear < 18) throw new AuthError('adult-required');
    }
    const user: AuthUser = { ...s.user, termsAccepted: true, adultConfirmed: true };
    const account = this.accounts.get(user.email ?? '');
    if (account) account.user = user;
    this.state.set({ ...s, user });
    return user;
  }

  async deleteAccount(password: string): Promise<void> {
    const s = this.require('parent');
    if (s.locked) throw new AuthError('session-expired');
    this.checkPassword(s.user, password);
    this.accounts.delete(s.user.email ?? '');
    for (const child of await this.childrenRepo.list()) await this.childrenRepo.remove(child.id);
    this.state.set(null);
  }

  /** Codes "sent" by email, per address (test helper). */
  readonly sentCodes = new Map<string, string>();

  async requestPasswordReset(email: string): Promise<void> {
    const key = email.trim().toLowerCase();
    if (this.accounts.has(key)) this.sentCodes.set(key, '12345678');
  }

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const key = input.email.trim().toLowerCase();
    const code = input.code.replace(/[\s-]/g, '').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
    const account = this.accounts.get(key);
    if (!account || this.sentCodes.get(key) !== code) throw new AuthError('invalid-reset-code');
    this.sentCodes.delete(key);
    account.password = input.newPassword;
    if (this.state()?.user.email === key) this.state.set(null);
  }

  /** Test helper: an account from before the legal documents existed. */
  markLegacyAccount(): void {
    const s = this.state();
    if (!s) return;
    const user: AuthUser = { ...s.user, termsAccepted: false, adultConfirmed: false };
    const account = this.accounts.get(user.email ?? '');
    if (account) account.user = user;
    this.state.set({ ...s, user });
  }

  async enterChild(childId: string): Promise<void> {
    const s = this.require('parent');
    this.state.set({ ...s, mode: 'child', locked: true, child: this.activeChildOrThrow(childId) });
  }

  async switchChild(childId: string): Promise<void> {
    const s = this.require('child');
    this.state.set({ ...s, child: this.activeChildOrThrow(childId) });
  }

  async exitChild(password: string): Promise<void> {
    const s = this.require('child');
    this.checkPassword(s.user, password);
    this.state.set({ ...s, mode: 'parent', locked: false, child: null });
  }

  async unlockParent(password: string): Promise<void> {
    const s = this.require('parent');
    this.checkPassword(s.user, password);
    this.state.set({ ...s, locked: false });
  }

  async lockParent(): Promise<void> {
    this.markParentLocked();
  }

  markParentLocked(): void {
    const s = this.state();
    if (s?.mode === 'parent') this.state.set({ ...s, locked: true });
  }

  async recordParentActivity(): Promise<void> {
    // Nothing to do in memory.
  }

  private require(mode: SessionMode) {
    const s = this.state();
    if (!s || s.mode !== mode) throw new AuthError('session-expired');
    return s;
  }

  private activeChildOrThrow(id: string): ChildProfile {
    const child = this.childrenRepo.get(id);
    if (!child || child.status !== 'active') throw new AuthError('child-unavailable');
    const { dateOfBirth: _private, ...visible } = child;
    return visible;
  }

  private checkPassword(user: AuthUser, password: string): void {
    const account = this.accounts.get(user.email ?? '');
    if (!account || account.password !== password) throw new AuthError('invalid-credentials');
  }
}

export function provideMockAuth(): Provider[] {
  return [
    MockChildrenRepository,
    MockAuthRepository,
    { provide: AUTH_REPOSITORY, useExisting: MockAuthRepository },
    { provide: DEVICE_SESSION, useExisting: MockAuthRepository },
    { provide: CHILDREN_REPOSITORY, useExisting: MockChildrenRepository },
  ];
}

function build(id: string, input: ChildProfileInput, status: ChildProfile['status']): ChildProfile {
  const age = ageFromDateOfBirth(input.dateOfBirth) ?? 0;
  return {
    id,
    nickname: input.nickname.trim(),
    age,
    ageGroup: ageGroupForAge(age),
    avatarId: input.avatarId,
    interests: [...input.interests],
    status,
    dateOfBirth: input.dateOfBirth,
  };
}

function toInput(child: ChildProfile): ChildProfileInput {
  return {
    nickname: child.nickname,
    dateOfBirth: child.dateOfBirth ?? '2018-01-01',
    avatarId: child.avatarId,
    interests: child.interests,
  };
}

function summary(child: ChildProfile): ChildSummary {
  return { id: child.id, nickname: child.nickname, age: child.age, ageGroup: child.ageGroup, avatarId: child.avatarId };
}
