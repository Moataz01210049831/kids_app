import { NodeEnv, validateEnv } from './env.validation';

const URI = 'mongodb+srv://user:s3cret-pass@cluster0.example.mongodb.net/?retryWrites=true';

describe('validateEnv', () => {
  it('applies defaults', () => {
    const env = validateEnv({ MONGODB_URI: URI });
    expect(env).toMatchObject({
      NODE_ENV: NodeEnv.Development,
      PORT: '3000',
      MONGODB_DB_NAME: 'creativity_world',
      API_BASE_PATH: '',
      TRUST_PROXY: 1,
      THROTTLE_LIMIT: 120,
    });
    expect(env.SWAGGER_ENABLED).toBeUndefined();
  });

  it('requires a MongoDB URI and never prints its value', () => {
    expect(() => validateEnv({})).toThrow(/MONGODB_URI/);
    let message = '';
    try {
      validateEnv({ MONGODB_URI: 'postgres://user:s3cret-pass@host' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/MONGODB_URI/);
    expect(message).not.toContain('s3cret-pass');
  });

  it('normalizes and validates the base path', () => {
    expect(validateEnv({ MONGODB_URI: URI, API_BASE_PATH: '/creativity-api/' }).API_BASE_PATH).toBe('/creativity-api');
    expect(() => validateEnv({ MONGODB_URI: URI, API_BASE_PATH: 'creativity-api' })).toThrow(/API_BASE_PATH/);
    expect(() => validateEnv({ MONGODB_URI: URI, API_BASE_PATH: '/../etc' })).toThrow(/API_BASE_PATH/);
  });

  it('parses booleans and numbers from strings', () => {
    const env = validateEnv({ MONGODB_URI: URI, SWAGGER_ENABLED: 'false', TRUST_PROXY: '2', THROTTLE_LIMIT: '10' });
    expect(env.SWAGGER_ENABLED).toBe(false);
    expect(env.TRUST_PROXY).toBe(2);
    expect(env.THROTTLE_LIMIT).toBe(10);
    expect(() => validateEnv({ MONGODB_URI: URI, SWAGGER_ENABLED: 'maybe' })).toThrow(/SWAGGER_ENABLED/);
  });

  it('accepts a socket path as PORT', () => {
    expect(validateEnv({ MONGODB_URI: URI, PORT: '/tmp/passenger.sock' }).PORT).toBe('/tmp/passenger.sock');
  });

  it('requires strong Swagger credentials when enabled in production', () => {
    const prod = { MONGODB_URI: URI, NODE_ENV: 'production', SWAGGER_ENABLED: 'true' };
    expect(() => validateEnv(prod)).toThrow(/SWAGGER_USER|SWAGGER_PASSWORD/);
    expect(() => validateEnv({ ...prod, SWAGGER_USER: 'admin', SWAGGER_PASSWORD: 'short' })).toThrow(/SWAGGER_PASSWORD/);
    expect(validateEnv({ ...prod, SWAGGER_USER: 'admin', SWAGGER_PASSWORD: 'a-long-password-1' }).SWAGGER_ENABLED).toBe(true);
    // Disabled in production: no credentials needed.
    expect(() => validateEnv({ MONGODB_URI: URI, NODE_ENV: 'production' })).not.toThrow();
  });
});
