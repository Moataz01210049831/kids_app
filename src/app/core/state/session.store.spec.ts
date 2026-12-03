import { TestBed } from '@angular/core/testing';

import { SessionStore } from './session.store';

describe('SessionStore', () => {
  beforeEach(() => localStorage.clear());

  it('starts signed out', () => {
    expect(TestBed.inject(SessionStore).isSignedIn()).toBe(false);
  });

  it('registers a parent and never stores the password', async () => {
    const store = TestBed.inject(SessionStore);
    await store.register({ name: '  محمد أحمد ', email: ' Parent@Example.com ', password: 'secret123' });

    expect(store.isSignedIn()).toBe(true);
    expect(store.parent()).toEqual({ name: 'محمد أحمد', email: 'parent@example.com' });
    expect(store.firstName()).toBe('محمد');
    expect(JSON.stringify(localStorage)).not.toContain('secret123');
  });

  it('logs in (mock until the API exists) without storing the password', async () => {
    const store = TestBed.inject(SessionStore);
    await store.login({ email: ' Parent@Example.com', password: 'secret123' });

    expect(store.isSignedIn()).toBe(true);
    expect(store.parent()?.email).toBe('parent@example.com');
    expect(JSON.stringify(localStorage)).not.toContain('secret123');
  });
});
