import { TestBed } from '@angular/core/testing';
import type { ActivatedRouteSnapshot, RouterStateSnapshot, UrlTree } from '@angular/router';
import { provideRouter, Router } from '@angular/router';

import { ChildrenStore } from '../state/children.store';
import { ParentAccessStore } from '../state/parent-access.store';
import { SessionStore } from '../state/session.store';

import { guestOnlyGuard, parentGuard, signedInGuard } from './auth.guards';

type Guard = typeof guestOnlyGuard;

describe('auth guards', () => {
  const run = (guard: Guard) =>
    TestBed.runInInjectionContext(() => guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot));
  const url = (result: unknown) => TestBed.inject(Router).serializeUrl(result as UrlTree);

  const signIn = () => TestBed.inject(SessionStore).register({ name: 'أب', email: 'a@b.co', password: 'x' });
  const addChild = () =>
    TestBed.inject(ChildrenStore).add({ nickname: 'أحمد', ageGroup: '7-9', avatarId: 'boy', interests: ['stories'] });

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  it('new visitors: start is open, child profile sends them to sign-up', () => {
    expect(run(guestOnlyGuard)).toBe(true);
    expect(url(run(signedInGuard))).toBe('/register');
  });

  it('signed in without a child: start goes to the child profile', async () => {
    await signIn();
    expect(url(run(guestOnlyGuard))).toBe('/children/new');
    expect(run(signedInGuard)).toBe(true);
  });

  it('signed in with a child: start goes home', async () => {
    await signIn();
    await addChild();
    expect(url(run(guestOnlyGuard))).toBe('/profiles');
  });

  it('parent area needs the parent PIN unlock', async () => {
    expect(url(run(parentGuard))).toBe('/register');
    await signIn();
    expect(url(run(parentGuard))).toBe('/profiles');

    await TestBed.inject(ParentAccessStore).createPin('1357');
    expect(run(parentGuard)).toBe(true);

    TestBed.inject(ParentAccessStore).lock();
    expect(url(run(parentGuard))).toBe('/profiles');
  });
});
