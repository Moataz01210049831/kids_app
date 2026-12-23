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
  const session = inject(SessionStore);
  if (!session.isSignedIn()) return inject(Router).parseUrl(APP_ROUTES.register);
  if (mustAcceptTerms(session)) return inject(Router).parseUrl(APP_ROUTES.terms);
  return true;
};

/**
 * Parent mode with an account that has not accepted the current legal documents: they come first
 * (the server refuses sharing until then). Child mode is not interrupted; the parent sees it next time.
 */
function mustAcceptTerms(session: SessionStore): boolean {
  return session.mode() === 'parent' && session.needsTermsAcceptance();
}

/** The acceptance screen itself: only while it is needed. */
export const termsGuard: CanActivateFn = () => {
  const session = inject(SessionStore);
  if (!session.isSignedIn()) return inject(Router).parseUrl(APP_ROUTES.register);
  if (mustAcceptTerms(session)) return true;
  return inject(Router).parseUrl(APP_ROUTES.home);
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
  if (mustAcceptTerms(session)) return inject(Router).parseUrl(APP_ROUTES.terms);
  if (session.isParentUnlocked()) return true;
  return inject(Router).parseUrl(APP_ROUTES.home);
};
