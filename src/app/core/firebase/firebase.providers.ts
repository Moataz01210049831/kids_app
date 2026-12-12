import type { EnvironmentProviders } from '@angular/core';
import { FirebaseApp, initializeApp, provideFirebaseApp } from '@angular/fire/app';
import { indexedDBLocalPersistence, initializeAuth, provideAuth } from '@angular/fire/auth';
import { initializeFirestore, persistentLocalCache, provideFirestore } from '@angular/fire/firestore';

import { environment } from '../../../environments/environment';

import { isFirebaseConfigured } from './firebase-config';

/** Whether the online Firebase backend is available in this build. */
export const FIREBASE_ENABLED = isFirebaseConfigured(environment.firebase);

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
    console.warn('[firebase] Not configured: fill in src/environments/firebase.config.ts. Using local mock data.');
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
