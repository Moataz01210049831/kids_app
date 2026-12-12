import type { FirebaseOptions } from 'firebase/app';

const REQUIRED_KEYS = ['apiKey', 'authDomain', 'projectId', 'appId'] as const;

/** True once real values replaced the placeholders in src/environments/firebase.config.ts. */
export function isFirebaseConfigured(config: FirebaseOptions): boolean {
  return REQUIRED_KEYS.every((key) => {
    const value = config[key];
    return typeof value === 'string' && value.length > 0 && !value.includes('REPLACE_ME');
  });
}
