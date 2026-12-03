import { Injectable, computed, signal } from '@angular/core';

import { APP_ROUTES } from '../constants/app-brand';

const STORAGE_KEY = 'onboarding.introSeen';

/**
 * Signal-based onboarding state.
 * The start screen reads `nextRoute`: the first visit goes to the intro slides,
 * later visits skip straight to sign-up.
 */
@Injectable({ providedIn: 'root' })
export class OnboardingStore {
  private readonly introSeen = signal(readFlag());

  readonly hasSeenIntro = this.introSeen.asReadonly();
  readonly nextRoute = computed(() => (this.introSeen() ? APP_ROUTES.register : APP_ROUTES.intro));

  markIntroSeen(): void {
    this.introSeen.set(true);
    try {
      localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      // Storage can be unavailable (private mode); the in-memory signal still works.
    }
  }
}

function readFlag(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}
