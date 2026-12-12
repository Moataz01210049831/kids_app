import type { AuthBackend } from './environment.types';
import { FIREBASE_CONFIG } from './firebase.config';

export const environment = {
  production: true,
  authBackend: 'rest' as AuthBackend,
  /** Production API on Namecheap (API_BASE_PATH=/creativity-api, version v1). Used by the Android APK. */
  apiBaseUrl: 'https://moatazhelwa.com/creativity-api/v1',
  firebase: FIREBASE_CONFIG,
};
