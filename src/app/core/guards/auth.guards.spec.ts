import { TestBed } from '@angular/core/testing';
import type { ActivatedRouteSnapshot, RouterStateSnapshot, UrlTree } from '@angular/router';
import { provideRouter, Router } from '@angular/router';

import { DEVICE_SESSION } from '../repositories/device-session';
import { ChildrenStore } from '../state/children.store';
import { SessionStore } from '../state/session.store';

import { activeChildGuard, guestOnlyGuard, parentGuard, signedInGuard } from './auth.guards';

type Guard = typeof guestOnlyGuard;

describe('auth guards', () => {
  const run = (guard: Guard) =>
    TestBed.runInInjectionContext(() => guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot));
  const url = async (result: unknown) => TestBed.inject(Router).serializeUrl((await result) as UrlTree);

  const signIn = () => TestBed.inject(SessionStore).register({ name: 'أب', email: 'a@b.co', password: 'secret123' });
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
});
