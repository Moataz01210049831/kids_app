import type { AuthBackend } from './environment.types';
import { FIREBASE_CONFIG } from './firebase.config';

// `ng build` (production) replaces this file with `environment.prod.ts` (see angular.json).
export const environment = {
  production: false,
  authBackend: 'rest' as AuthBackend,
  /** NestJS API run locally (`cd backend && npm run start:dev`). */
  // TEMPORARY: browser test against production. Revert to 'http://localhost:3000/v1' afterwards.
  apiBaseUrl: 'https://moatazhelwa.com/creativity-api/v1',
  /** Kept for reference only; Firebase is not initialized while authBackend is 'rest'. */
  firebase: FIREBASE_CONFIG,
};
