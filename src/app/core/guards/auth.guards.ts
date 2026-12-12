import { inject } from '@angular/core';
import type { CanActivateFn } from '@angular/router';
import { Router } from '@angular/router';

import { APP_ROUTES } from '../constants/app-brand';
import { ChildrenStore } from '../state/children.store';
import { ParentAccessStore } from '../state/parent-access.store';
import { SessionStore } from '../state/session.store';

/** Where a signed-in parent belongs: home if they have a child profile, otherwise create one. */
function signedInHome(): string {
  return inject(ChildrenStore).hasChildren() ? APP_ROUTES.home : APP_ROUTES.newChild;
}

/** Start/intro screens: signed-in parents skip straight into the app. */
export const guestOnlyGuard: CanActivateFn = () => {
  if (!inject(SessionStore).isSignedIn()) return true;
  return inject(Router).parseUrl(signedInHome());
};

/** Screens that need a parent account (e.g. creating a child profile). */
export const signedInGuard: CanActivateFn = () => {
  if (inject(SessionStore).isSignedIn()) return true;
  return inject(Router).parseUrl(APP_ROUTES.register);
};

/** The child area (home, explore, create...) needs a picked child profile. */
export const activeChildGuard: CanActivateFn = () => {
  if (!inject(SessionStore).isSignedIn()) return inject(Router).parseUrl(APP_ROUTES.register);
  if (inject(ChildrenStore).activeChild()) return true;
  return inject(Router).parseUrl(APP_ROUTES.home);
};

/**
 * Parent area: a signed-in parent who unlocked parent mode with their PIN (expires after a while).
 * Otherwise back to "من يشاهد الآن؟", where the parent card asks for the PIN.
 */
export const parentGuard: CanActivateFn = () => {
  if (!inject(SessionStore).isSignedIn()) return inject(Router).parseUrl(APP_ROUTES.register);
  if (inject(ParentAccessStore).isUnlockedNow()) return true;
  return inject(Router).parseUrl(APP_ROUTES.home);
};
