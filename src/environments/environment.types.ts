/** Which authentication backend the app talks to. Only one is ever active; there is no silent fallback. */
export type AuthBackend = 'rest' | 'firebase';
