import type { Provider } from '@angular/core';

import { FirebaseAuthRepository } from '../firebase/firebase-auth.repository';
import { FIREBASE_ENABLED } from '../firebase/firebase.providers';
import { FirestoreChildrenRepository } from '../firebase/firestore-children.repository';

import { AUTH_REPOSITORY } from './auth.repository';
import { CHILDREN_REPOSITORY } from './children.repository';
import { IMAGE_STORAGE, LocalImageStorage } from './image-storage';

/**
 * Binds repository interfaces to their implementations. Swapping Firebase for an ASP.NET Core backend
 * later only changes this file.
 *
 * Phase 1: the bindings exist, but pages still use the local stores (SessionStore, ChildrenStore);
 * Phase 2 moves those stores onto AUTH_REPOSITORY / CHILDREN_REPOSITORY.
 */
export function provideRepositories(): Provider[] {
  const remote: Provider[] = FIREBASE_ENABLED
    ? [
        { provide: AUTH_REPOSITORY, useClass: FirebaseAuthRepository },
        { provide: CHILDREN_REPOSITORY, useClass: FirestoreChildrenRepository },
      ]
    : [];
  return [...remote, { provide: IMAGE_STORAGE, useExisting: LocalImageStorage }];
}
