import { stripBasePath } from './base-path.middleware';

describe('stripBasePath', () => {
  const base = '/creativity-api';

  it('removes the prefix when the proxy forwards it', () => {
    expect(stripBasePath('/creativity-api/v1/health', base)).toBe('/v1/health');
    expect(stripBasePath('/creativity-api', base)).toBe('/');
    expect(stripBasePath('/creativity-api?x=1', base)).toBe('/?x=1');
  });

  it('leaves already-stripped and unrelated URLs alone', () => {
    expect(stripBasePath('/v1/health', base)).toBe('/v1/health');
    expect(stripBasePath('/creativity-apix/v1', base)).toBe('/creativity-apix/v1');
    expect(stripBasePath('/v1/health', '')).toBe('/v1/health');
  });
});
