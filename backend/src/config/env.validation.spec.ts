import { NodeEnv, validateEnv } from './env.validation';

const URI = 'mongodb+srv://user:s3cret-pass@cluster0.example.mongodb.net/?retryWrites=true';
const STORAGE = '/home/example/creativity-data/artworks';
const SECRET = 'x'.repeat(40);

describe('validateEnv', () => {
  it('applies defaults', () => {
    const env = validateEnv({ JWT_ACCESS_SECRET: SECRET, MONGODB_URI: URI });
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
    expect(() => validateEnv({ JWT_ACCESS_SECRET: SECRET })).toThrow(/MONGODB_URI/);
    let message = '';
    try {
      validateEnv({ JWT_ACCESS_SECRET: SECRET, MONGODB_URI: 'postgres://user:s3cret-pass@host' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/MONGODB_URI/);
    expect(message).not.toContain('s3cret-pass');
  });

  it('normalizes and validates the base path', () => {
    expect(
      validateEnv({ JWT_ACCESS_SECRET: SECRET, MONGODB_URI: URI, API_BASE_PATH: '/creativity-api/' }).API_BASE_PATH,
    ).toBe('/creativity-api');
    expect(() => validateEnv({ JWT_ACCESS_SECRET: SECRET, MONGODB_URI: URI, API_BASE_PATH: 'creativity-api' })).toThrow(
      /API_BASE_PATH/,
    );
    expect(() => validateEnv({ JWT_ACCESS_SECRET: SECRET, MONGODB_URI: URI, API_BASE_PATH: '/../etc' })).toThrow(
      /API_BASE_PATH/,
    );
  });

  it('parses booleans and numbers from strings', () => {
    const env = validateEnv({
      JWT_ACCESS_SECRET: SECRET,
      MONGODB_URI: URI,
      SWAGGER_ENABLED: 'false',
      TRUST_PROXY: '2',
      THROTTLE_LIMIT: '10',
    });
    expect(env.SWAGGER_ENABLED).toBe(false);
    expect(env.TRUST_PROXY).toBe(2);
    expect(env.THROTTLE_LIMIT).toBe(10);
    expect(() => validateEnv({ JWT_ACCESS_SECRET: SECRET, MONGODB_URI: URI, SWAGGER_ENABLED: 'maybe' })).toThrow(
      /SWAGGER_ENABLED/,
    );
  });

  it('accepts a socket path as PORT', () => {
    expect(validateEnv({ JWT_ACCESS_SECRET: SECRET, MONGODB_URI: URI, PORT: '/tmp/passenger.sock' }).PORT).toBe(
      '/tmp/passenger.sock',
    );
  });

  it('requires strong Swagger credentials when enabled in production', () => {
    const prod = {
      JWT_ACCESS_SECRET: SECRET,
      MONGODB_URI: URI,
      NODE_ENV: 'production',
      SWAGGER_ENABLED: 'true',
      ARTWORK_STORAGE_PATH: STORAGE,
    };
    expect(() => validateEnv(prod)).toThrow(/SWAGGER_USER|SWAGGER_PASSWORD/);
    expect(() => validateEnv({ ...prod, SWAGGER_USER: 'admin', SWAGGER_PASSWORD: 'short' })).toThrow(
      /SWAGGER_PASSWORD/,
    );
    expect(validateEnv({ ...prod, SWAGGER_USER: 'admin', SWAGGER_PASSWORD: 'a-long-password-1' }).SWAGGER_ENABLED).toBe(
      true,
    );
    // Disabled in production: no credentials needed.
    expect(() =>
      validateEnv({
        JWT_ACCESS_SECRET: SECRET,
        MONGODB_URI: URI,
        NODE_ENV: 'production',
        ARTWORK_STORAGE_PATH: STORAGE,
      }),
    ).not.toThrow();
  });

  it('requires an artwork storage path in production only, and applies artwork defaults', () => {
    expect(() => validateEnv({ JWT_ACCESS_SECRET: SECRET, MONGODB_URI: URI, NODE_ENV: 'production' })).toThrow(
      /ARTWORK_STORAGE_PATH/,
    );
    expect(validateEnv({ JWT_ACCESS_SECRET: SECRET, MONGODB_URI: URI })).toMatchObject({
      ARTWORK_MAX_UPLOAD_MB: 10,
      ARTWORK_MAX_PER_CHILD: 300,
      ARTWORK_MAX_MB_PER_PARENT: 500,
      ARTWORK_STORAGE_MAX_MB: 5120,
      IMAGE_PROCESSING_CONCURRENCY: 1,
    });
    expect(() =>
      validateEnv({ JWT_ACCESS_SECRET: SECRET, MONGODB_URI: URI, IMAGE_PROCESSING_CONCURRENCY: '16' }),
    ).toThrow(/IMAGE_PROCESSING_CONCURRENCY/);
  });

  it('requires a long random JWT secret and applies auth defaults', () => {
    expect(() => validateEnv({ MONGODB_URI: URI })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => validateEnv({ MONGODB_URI: URI, JWT_ACCESS_SECRET: 'short-secret' })).toThrow(/JWT_ACCESS_SECRET/);
    expect(validateEnv({ MONGODB_URI: URI, JWT_ACCESS_SECRET: SECRET })).toMatchObject({
      JWT_ACCESS_TTL_MINUTES: 15,
      REFRESH_TOKEN_TTL_DAYS: 30,
      JWT_ISSUER: 'creativity-world-api',
      JWT_AUDIENCE: 'creativity-world-app',
    });
    expect(() => validateEnv({ MONGODB_URI: URI, JWT_ACCESS_SECRET: SECRET, JWT_ACCESS_TTL_MINUTES: '600' })).toThrow(
      /JWT_ACCESS_TTL_MINUTES/,
    );
  });
});
