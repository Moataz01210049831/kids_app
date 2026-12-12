import { AuthError } from '../repositories/auth.repository';

import { authErrorMessage, formatWait } from './auth-error-messages';

describe('authErrorMessage', () => {
  it('shows one message for a wrong password or unknown email', () => {
    expect(authErrorMessage(new AuthError('invalid-credentials'))).toBe('البريد الإلكتروني أو كلمة المرور غير صحيحة');
  });

  it('tells the user how long to wait', () => {
    expect(authErrorMessage(new AuthError('too-many-requests', 30))).toContain('30 ثانية');
    expect(authErrorMessage(new AuthError('too-many-requests'))).toContain('بعد قليل');
  });

  it('falls back to a generic message', () => {
    expect(authErrorMessage(new Error('x'))).toBe('حدث خطأ غير متوقع، حاول مرة أخرى');
  });

  it('counts in Arabic', () => {
    expect(formatWait(1)).toBe('ثانية');
    expect(formatWait(2)).toBe('ثانيتين');
    expect(formatWait(5)).toBe('5 ثوانٍ');
    expect(formatWait(45)).toBe('45 ثانية');
    expect(formatWait(60)).toBe('دقيقة');
    expect(formatWait(120)).toBe('دقيقتين');
    expect(formatWait(300)).toBe('5 دقائق');
    expect(formatWait(900)).toBe('15 دقيقة');
  });
});
