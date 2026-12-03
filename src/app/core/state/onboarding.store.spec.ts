import { TestBed } from '@angular/core/testing';

import { OnboardingStore } from './onboarding.store';

describe('OnboardingStore', () => {
  beforeEach(() => localStorage.clear());

  it('sends first-time users to the intro', () => {
    const store = TestBed.inject(OnboardingStore);
    expect(store.nextRoute()).toBe('/intro');
  });

  it('sends returning users to sign-up and persists the flag', () => {
    const store = TestBed.inject(OnboardingStore);
    store.markIntroSeen();
    expect(store.nextRoute()).toBe('/register');
    expect(localStorage.getItem('onboarding.introSeen')).toBe('1');
  });
});
