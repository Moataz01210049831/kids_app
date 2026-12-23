import { parseResetCode } from './forgot-password.page';

describe('parseResetCode', () => {
  it.each([
    ['12345678', '12345678'],
    [' 1234 5678 ', '12345678'],
    ['1234-5678', '12345678'],
    ['١٢٣٤٥٦٧٨', '12345678'],
    ['۱۲۳۴ ۵۶۷۸', '12345678'],
  ])('reads %j as %s', (raw, code) => {
    expect(parseResetCode(raw)).toBe(code);
  });

  it.each(['', '1234567', '123456789', '1234567a', 'abcdefgh'])('refuses %j', (raw) => {
    expect(parseResetCode(raw)).toBeNull();
  });
});
