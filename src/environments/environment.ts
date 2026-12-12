import { FIREBASE_CONFIG } from './firebase.config';

// `ng build` (production) replaces this file with `environment.prod.ts` (see angular.json).
export const environment = {
  production: false,
  /** The same online Firebase project is used in development and production (Spark plan). */
  firebase: FIREBASE_CONFIG,
};
