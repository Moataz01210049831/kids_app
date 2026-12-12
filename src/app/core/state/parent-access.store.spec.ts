import { TestBed } from '@angular/core/testing';

import { ParentAccessStore } from './parent-access.store';

describe('ParentAccessStore', () => {
  beforeEach(() => localStorage.clear());

  it('creates a PIN, stores only a hash and unlocks parent mode', async () => {
    const access = TestBed.inject(ParentAccessStore);
    expect(access.hasPin()).toBe(false);

    await access.createPin('2468');

    expect(access.hasPin()).toBe(true);
    expect(access.isUnlockedNow()).toBe(true);
    expect(localStorage.getItem('parent.pinHash')).not.toContain('2468');
  });

  it('verifies the PIN and expires the unlock', async () => {
    const access = TestBed.inject(ParentAccessStore);
    await access.createPin('2468');
    access.lock();

    expect((await access.verify('1111')).ok).toBe(false);
    expect(await access.verify('2468')).toEqual({ ok: true });
    expect(access.isUnlockedNow(Date.now() + 16 * 60_000)).toBe(false);
  });

  it('locks out after too many wrong attempts', async () => {
    const access = TestBed.inject(ParentAccessStore);
    await access.createPin('2468');
    access.lock();
    const now = Date.now();

    for (let i = 0; i < 4; i++) await access.verify('0000', now);
    expect(await access.verify('0000', now)).toMatchObject({ ok: false, reason: 'locked' });
    expect(await access.verify('2468', now + 1000)).toMatchObject({ ok: false, reason: 'locked' });
    expect(await access.verify('2468', now + 61_000)).toEqual({ ok: true });
  });
});
