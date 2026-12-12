import type { EnvironmentProviders } from '@angular/core';
import { FirebaseApp, initializeApp, provideFirebaseApp } from '@angular/fire/app';
import { indexedDBLocalPersistence, initializeAuth, provideAuth } from '@angular/fire/auth';
import { initializeFirestore, persistentLocalCache, provideFirestore } from '@angular/fire/firestore';

import { environment } from '../../../environments/environment';

import { isFirebaseConfigured } from './firebase-config';

/**
 * Firebase is only initialized when it is the selected backend AND configured. With authBackend 'rest'
 * (the default) no Firebase code runs, so there is no second auth system next to the REST API.
 */
export const FIREBASE_ENABLED = environment.authBackend === 'firebase' && isFirebaseConfigured(environment.firebase);

/**
 * Firebase services used on the free Spark plan: Authentication and Cloud Firestore.
 *
 * - Cloud Storage and Cloud Functions are not initialized: new projects need the Blaze plan for them.
 *   They stay behind interfaces (ImageStorage, ArtworkWorkflowGateway) until that decision is made.
 * - No emulator code runs in the app; the emulator is only used by the Security Rules tests.
 * - Auth uses IndexedDB persistence explicitly: inside the Capacitor WebView this restores the session
 *   after the app restarts and avoids loading the popup/redirect helpers that getAuth() pulls in.
 * - Firestore keeps a persistent local cache to save reads and to work offline.
 */
export function provideFirebase(): EnvironmentProviders[] {
  if (!FIREBASE_ENABLED) {
    if (environment.authBackend === 'firebase') {
      throw new Error('[firebase] authBackend is "firebase" but src/environments/firebase.config.ts is not filled in');
    }
    return [];
  }
  return [
    provideFirebaseApp(() => initializeApp(environment.firebase)),
    provideAuth((injector) => initializeAuth(injector.get(FirebaseApp), { persistence: indexedDBLocalPersistence })),
    provideFirestore((injector) =>
      initializeFirestore(injector.get(FirebaseApp), { localCache: persistentLocalCache() }),
    ),
  ];
}
