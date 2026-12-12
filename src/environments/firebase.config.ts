import type { FirebaseOptions } from 'firebase/app';

/**
 * Web app config of the Firebase project (Firebase Console → Project settings → Your apps → Web app).
 *
 * These values are public identifiers, not secrets: every APK and web build contains them.
 * Access to data is protected by Firestore Security Rules (firestore.rules), not by hiding this config.
 *
 * Until real values are filled in, the app runs on its local mock data (see isFirebaseConfigured()).
 */
export const FIREBASE_CONFIG: FirebaseOptions = {
  apiKey: 'REPLACE_ME',
  authDomain: 'REPLACE_ME.firebaseapp.com',
  projectId: 'REPLACE_ME',
  storageBucket: 'REPLACE_ME.firebasestorage.app',
  messagingSenderId: 'REPLACE_ME',
  appId: 'REPLACE_ME',
};
