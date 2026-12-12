import { isStorableImageUrl } from '../repositories/image-storage';

import { toAuthErrorCode } from './auth-errors';
import { fromChildProfileDoc, toChildProfileDoc } from './child-profile.mapper';
import { isFirebaseConfigured } from './firebase-config';

describe('isFirebaseConfigured', () => {
  const real = { apiKey: 'AIza123', authDomain: 'app.firebaseapp.com', projectId: 'app', appId: '1:2:web:3' };

  it('is false while placeholders remain', () => {
    expect(isFirebaseConfigured({ ...real, apiKey: 'REPLACE_ME' })).toBe(false);
    expect(isFirebaseConfigured({ ...real, projectId: '' })).toBe(false);
    expect(isFirebaseConfigured({})).toBe(false);
  });

  it('is true with real values', () => {
    expect(isFirebaseConfigured(real)).toBe(true);
  });
});

describe('toAuthErrorCode', () => {
  it('maps Firebase codes to app codes without leaking which part was wrong', () => {
    expect(toAuthErrorCode({ code: 'auth/email-already-in-use' })).toBe('email-in-use');
    expect(toAuthErrorCode({ code: 'auth/user-not-found' })).toBe('invalid-credentials');
    expect(toAuthErrorCode({ code: 'auth/wrong-password' })).toBe('invalid-credentials');
    expect(toAuthErrorCode({ code: 'auth/network-request-failed' })).toBe('network');
  });

  it('falls back to unknown', () => {
    expect(toAuthErrorCode(new Error('boom'))).toBe('unknown');
    expect(toAuthErrorCode(null)).toBe('unknown');
  });
});

describe('child profile mapper', () => {
  const input = {
    nickname: '  بطل ',
    ageGroup: '7-9' as const,
    avatarId: 'boy' as const,
    interests: ['drawing' as const],
  };

  it('writes only the allowed fields with a trimmed nickname', () => {
    const doc = toChildProfileDoc('p1', input, 'TS');
    expect(Object.keys(doc).sort()).toEqual(['ageGroup', 'avatarId', 'createdAt', 'interests', 'nickname', 'parentId']);
    expect(doc.nickname).toBe('بطل');
    expect(doc.parentId).toBe('p1');
  });

  it('reads Firestore timestamps and tolerates a pending server timestamp', () => {
    const at = new Date('2026-12-01T10:00:00Z');
    const doc = toChildProfileDoc('p1', input, { toDate: () => at });
    expect(fromChildProfileDoc('c1', doc)).toMatchObject({ id: 'c1', nickname: 'بطل', createdAt: at.toISOString() });
    expect(fromChildProfileDoc('c1', { ...doc, createdAt: null }).createdAt).toMatch(/^\d{4}-/);
  });
});

describe('isStorableImageUrl', () => {
  it('never allows inline Base64 images in the database', () => {
    expect(isStorableImageUrl('data:image/png;base64,AAAA')).toBe(false);
    expect(isStorableImageUrl('http://example.com/a.png')).toBe(false);
  });

  it('allows https links and bundled assets', () => {
    expect(isStorableImageUrl('https://cdn.example.com/a.webp')).toBe(true);
    expect(isStorableImageUrl('assets/images/artworks/cat.webp')).toBe(true);
  });
});
