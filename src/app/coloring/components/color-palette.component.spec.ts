import { hslToHex } from './color-palette.component';

describe('hslToHex', () => {
  it('converts the primaries and greys', () => {
    expect(hslToHex(0, 100, 50)).toBe('#ff0000');
    expect(hslToHex(120, 100, 50)).toBe('#00ff00');
    expect(hslToHex(240, 100, 50)).toBe('#0000ff');
    expect(hslToHex(0, 0, 100)).toBe('#ffffff');
    expect(hslToHex(300, 75, 20)).toMatch(/^#[0-9a-f]{6}$/);
  });
});
