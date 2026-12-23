import { TestBed } from '@angular/core/testing';

import { AuthError } from '../repositories/auth.repository';
import { TEST_CONSENT } from '../testing/test-consent';

import { SessionStore } from './session.store';

describe('SessionStore', () => {
  beforeEach(() => localStorage.clear());

  it('starts signed out after restore', async () => {
    const store = TestBed.inject(SessionStore);
    expect(store.isRestoring()).toBe(true);
    await store.restore();
    expect(store.isRestoring()).toBe(false);
    expect(store.isSignedIn()).toBe(false);
  });

  it('removes the old device-only mock session', async () => {
    localStorage.setItem('session.parent', JSON.stringify({ name: 'x', email: 'x@y.z' }));
    await TestBed.inject(SessionStore).restore();
    expect(localStorage.getItem('session.parent')).toBeNull();
  });

  it('registers a parent through the auth repository and signs in', async () => {
    const store = TestBed.inject(SessionStore);
    await store.register({
      name: '  محمد أحمد ',
      email: ' Parent@Example.com ',
      password: 'secret123',
      ...TEST_CONSENT,
    });

    expect(store.isSignedIn()).toBe(true);
    expect(store.parent()).toEqual({ name: 'محمد أحمد', email: 'parent@example.com' });
    expect(store.firstName()).toBe('محمد');
    expect(JSON.stringify(localStorage)).not.toContain('secret123');
  });

  it('passes auth errors through to the page', async () => {
    const store = TestBed.inject(SessionStore);
    await store.register({ name: 'أب', email: 'a@b.co', password: 'secret123', ...TEST_CONSENT });
    await store.signOut();
    expect(store.isSignedIn()).toBe(false);

    await expect(store.login({ email: 'a@b.co', password: 'wrong' })).rejects.toBeInstanceOf(AuthError);
    await store.login({ email: 'A@B.co', password: 'secret123' });
    expect(store.parent()?.email).toBe('a@b.co');
  });
});
