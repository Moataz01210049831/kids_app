import { inject } from '@angular/core';
import type { CanActivateFn } from '@angular/router';
import { Router } from '@angular/router';

import { APP_ROUTES } from '../constants/app-brand';
import { ChildrenStore } from '../state/children.store';
import { SessionStore } from '../state/session.store';

/**
 * Navigation guards. They only decide which screen to show: every permission is enforced by the server
 * (a child token can't call parent endpoints, a locked parent session can't either).
 */

/** Start/intro screens: signed-in families skip straight into the app. */
export const guestOnlyGuard: CanActivateFn = async () => {
  const session = inject(SessionStore);
  const router = inject(Router);
  if (!session.isSignedIn()) return true;
  if (session.isChildMode()) return router.parseUrl(APP_ROUTES.kidHome);
  const children = inject(ChildrenStore);
  await children.ensureProfiles();
  // Unknown (offline) counts as "has children": the picker shows the error and a retry.
  const known = children.hasLoadedProfiles();
  return router.parseUrl(!known || children.hasChildren() ? APP_ROUTES.home : APP_ROUTES.newChild);
};

/** "Who is using the app?": any signed-in family, in either mode. */
export const signedInGuard: CanActivateFn = () => {
  if (inject(SessionStore).isSignedIn()) return true;
  return inject(Router).parseUrl(APP_ROUTES.register);
};

/** The child area needs a child-mode session (started by the server). */
export const activeChildGuard: CanActivateFn = () => {
  const session = inject(SessionStore);
  if (!session.isSignedIn()) return inject(Router).parseUrl(APP_ROUTES.register);
  if (session.isChildMode() && inject(ChildrenStore).activeChild()) return true;
  return inject(Router).parseUrl(APP_ROUTES.home);
};

/**
 * Parent area and profile management: parent mode with the parent area unlocked. Otherwise back to
 * "من يشاهد الآن؟", where the parent card asks for the password.
 */
export const parentGuard: CanActivateFn = () => {
  const session = inject(SessionStore);
  if (!session.isSignedIn()) return inject(Router).parseUrl(APP_ROUTES.register);
  if (session.isParentUnlocked()) return true;
  return inject(Router).parseUrl(APP_ROUTES.home);
};
