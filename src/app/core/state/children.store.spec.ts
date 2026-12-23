import { TestBed } from '@angular/core/testing';

import type { ChildProfileInput } from '../models';
import { AuthError } from '../repositories/auth.repository';
import { TEST_CONSENT } from '../testing/test-consent';

import { ChildrenStore } from './children.store';
import { SessionStore } from './session.store';

describe('ChildrenStore', () => {
  const signUp = (email = 'a@b.co') =>
    TestBed.inject(SessionStore).register({ name: 'أب', email, password: 'secret123', ...TEST_CONSENT });
  const input = (nickname: string, dateOfBirth = '2018-03-14'): ChildProfileInput => ({
    nickname,
    dateOfBirth,
    avatarId: 'cat',
    interests: ['drawing'],
  });

  beforeEach(() => localStorage.clear());

  it('creates profiles on the backend; nothing is stored on the device', async () => {
    await signUp();
    const store = TestBed.inject(ChildrenStore);
    expect(store.hasChildren()).toBe(false);

    const child = await store.add(input(' أحمد '));
    expect(child).toMatchObject({ nickname: 'أحمد', dateOfBirth: '2018-03-14', status: 'active' });
    expect(child.age).toBeGreaterThanOrEqual(8);
    expect(store.count()).toBe(1);
    expect(store.children()).toHaveLength(1);
    expect(localStorage.getItem('children.profiles')).toBeNull();
    expect(JSON.stringify(localStorage)).not.toContain('2018-03-14');
  });

  it('keeps dates of birth out of the picker list', async () => {
    await signUp();
    const store = TestBed.inject(ChildrenStore);
    await store.add(input('ليلى'));
    await store.loadProfiles();
    expect(store.profiles()[0]).not.toHaveProperty('dateOfBirth');
    expect(store.profiles()[0]).toMatchObject({ nickname: 'ليلى', ageGroup: '7-9' });
  });

  it('selecting a child starts child mode; selecting a sibling switches', async () => {
    await signUp();
    const store = TestBed.inject(ChildrenStore);
    const session = TestBed.inject(SessionStore);
    const a = await store.add(input('أحمد'));
    const b = await store.add(input('ليلى'));

    await store.select(a.id);
    expect(session.isChildMode()).toBe(true);
    expect(store.activeChild()?.nickname).toBe('أحمد');
    expect(store.activeChild()).not.toHaveProperty('dateOfBirth');
    // Parent data is gone in child mode; the picker shows the siblings.
    expect(store.children()).toEqual([]);
    await store.loadProfiles();
    expect(store.profiles().map((c) => c.id)).toEqual([a.id, b.id]);

    await store.select(b.id);
    expect(store.activeChild()?.id).toBe(b.id);
  });

  it('deactivated profiles leave the picker and cannot be selected', async () => {
    await signUp();
    const store = TestBed.inject(ChildrenStore);
    const child = await store.add(input('أحمد'));
    await store.setActive(child.id, false);
    expect(store.profiles()).toEqual([]);
    expect(store.children()[0].status).toBe('inactive');
    await expect(store.select(child.id)).rejects.toBeInstanceOf(AuthError);

    await store.setActive(child.id, true);
    expect(store.profiles()).toHaveLength(1);
    await store.remove(child.id);
    expect(store.children()).toEqual([]);
    expect(store.profiles()).toEqual([]);
  });

  it('clears every list when the account changes', async () => {
    await signUp();
    const store = TestBed.inject(ChildrenStore);
    await store.add(input('أحمد'));
    expect(store.children()).toHaveLength(1);

    await TestBed.inject(SessionStore).signOut();
    await store.loadProfiles();
    expect(store.children()).toEqual([]);
    expect(store.profiles()).toEqual([]);
    expect(store.hasLoadedProfiles()).toBe(false);
  });
});
