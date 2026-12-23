import { TestBed } from '@angular/core/testing';
import type { ActivatedRouteSnapshot, RouterStateSnapshot, UrlTree } from '@angular/router';
import { provideRouter, Router } from '@angular/router';

import { LEGAL_VERSION } from '../legal/legal-documents.generated';
import { DEVICE_SESSION } from '../repositories/device-session';
import { ChildrenStore } from '../state/children.store';
import { SessionStore } from '../state/session.store';
import { MockAuthRepository } from '../testing/mock-auth.repository';
import { TEST_CONSENT } from '../testing/test-consent';

import { activeChildGuard, guestOnlyGuard, parentGuard, signedInGuard, termsGuard } from './auth.guards';

type Guard = typeof guestOnlyGuard;

describe('auth guards', () => {
  const run = (guard: Guard) =>
    TestBed.runInInjectionContext(() => guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot));
  const url = async (result: unknown) => TestBed.inject(Router).serializeUrl((await result) as UrlTree);

  const signIn = () =>
    TestBed.inject(SessionStore).register({ name: 'أب', email: 'a@b.co', password: 'secret123', ...TEST_CONSENT });
  const addChild = () =>
    TestBed.inject(ChildrenStore).add({ nickname: 'أحمد', dateOfBirth: '2017-01-01', avatarId: 'boy', interests: [] });

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  it('new visitors: start is open, everything else sends them to sign-up', async () => {
    expect(await run(guestOnlyGuard)).toBe(true);
    expect(await url(run(signedInGuard))).toBe('/register');
    expect(await url(run(parentGuard))).toBe('/register');
    expect(await url(run(activeChildGuard))).toBe('/register');
  });

  it('signed in without a child: start goes to the child profile form', async () => {
    await signIn();
    expect(await url(run(guestOnlyGuard))).toBe('/children/new');
    expect(run(signedInGuard)).toBe(true);
  });

  it('signed in with a child: start goes to the profile picker', async () => {
    await signIn();
    await addChild();
    expect(await url(run(guestOnlyGuard))).toBe('/profiles');
  });

  it('parent area needs parent mode with the parent area unlocked', async () => {
    await signIn();
    expect(run(parentGuard)).toBe(true);

    TestBed.inject(DEVICE_SESSION).markParentLocked();
    expect(await url(run(parentGuard))).toBe('/profiles');

    await TestBed.inject(DEVICE_SESSION).unlockParent('secret123');
    expect(run(parentGuard)).toBe(true);
  });

  it('child mode: only the child area and the picker; never the parent area', async () => {
    await signIn();
    const child = await addChild();
    expect(await url(run(activeChildGuard))).toBe('/profiles');

    await TestBed.inject(ChildrenStore).select(child.id);
    expect(run(activeChildGuard)).toBe(true);
    expect(run(signedInGuard)).toBe(true);
    expect(await url(run(parentGuard))).toBe('/profiles');
    expect(await url(run(guestOnlyGuard))).toBe('/kids/home');

    await TestBed.inject(DEVICE_SESSION).exitChild('secret123');
    expect(run(parentGuard)).toBe(true);
    expect(await url(run(activeChildGuard))).toBe('/profiles');
  });

  it('accounts that have not accepted the current terms see the acceptance screen first', async () => {
    await signIn();
    expect(await url(run(termsGuard))).toBe('/profiles');

    TestBed.inject(MockAuthRepository).markLegacyAccount();
    expect(await url(run(signedInGuard))).toBe('/terms');
    expect(await url(run(parentGuard))).toBe('/terms');
    expect(run(termsGuard)).toBe(true);
    // Even while the parent area is locked (the screen asks for the password).
    TestBed.inject(DEVICE_SESSION).markParentLocked();
    expect(await url(run(signedInGuard))).toBe('/terms');
    expect(run(termsGuard)).toBe(true);

    await TestBed.inject(DEVICE_SESSION).unlockParent('secret123');
    await TestBed.inject(SessionStore).acceptTerms({ termsVersion: LEGAL_VERSION, birthYear: 1980 });
    expect(run(signedInGuard)).toBe(true);
    expect(run(parentGuard)).toBe(true);
    expect(await url(run(termsGuard))).toBe('/profiles');
  });

  it('child mode is not interrupted by the terms screen', async () => {
    await signIn();
    const child = await addChild();
    await TestBed.inject(ChildrenStore).select(child.id);
    TestBed.inject(MockAuthRepository).markLegacyAccount();
    expect(run(activeChildGuard)).toBe(true);
    expect(run(signedInGuard)).toBe(true);
    expect(await url(run(termsGuard))).toBe('/profiles');
  });

  it('signed-out visitors never reach the acceptance screen', async () => {
    expect(await url(run(termsGuard))).toBe('/register');
  });
});
