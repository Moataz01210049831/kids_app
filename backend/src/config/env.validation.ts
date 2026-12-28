import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  validateSync,
} from 'class-validator';

export enum NodeEnv {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

const toBoolean = ({ value }: { value: unknown }): unknown => {
  if (value === undefined || value === '') return undefined;
  if (value === true || value === 'true' || value === '1') return true;
  if (value === false || value === 'false' || value === '0') return false;
  return value;
};

const trimTrailingSlash = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().replace(/\/+$/, '') : value;

/**
 * Every environment variable the API reads. The app refuses to start if any is missing or invalid.
 * Secrets (MONGODB_URI, SWAGGER_PASSWORD) only ever come from the server environment.
 */
export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  /** A TCP port, or a socket path when the hosting provides one. */
  @IsString()
  @Matches(/^(\d{1,5}|[\w./\\:-]+)$/)
  PORT = '3000';

  @IsString()
  @Matches(/^mongodb(\+srv)?:\/\/.+/, { message: 'MONGODB_URI must be a mongodb:// or mongodb+srv:// URI' })
  MONGODB_URI: string;

  @IsString()
  @Matches(/^[\w-]{1,63}$/)
  MONGODB_DB_NAME = 'creativity_world';

  /** URL prefix the API is mounted under, e.g. /creativity-api. Empty when served at the root. */
  @Transform(trimTrailingSlash)
  @IsString()
  @Matches(/^(\/[a-z0-9][a-z0-9-]*)*$/, { message: 'API_BASE_PATH must look like /creativity-api' })
  API_BASE_PATH = '';

  /** Comma-separated list of allowed browser origins. */
  @IsString()
  CORS_ORIGINS = '';

  @Transform(toBoolean)
  @IsOptional()
  @IsBoolean()
  SWAGGER_ENABLED?: boolean;

  @ValidateIf((env: EnvironmentVariables) => env.NODE_ENV === NodeEnv.Production && env.SWAGGER_ENABLED === true)
  @IsString()
  @MinLength(3)
  @MaxLength(64)
  SWAGGER_USER?: string;

  @ValidateIf((env: EnvironmentVariables) => env.NODE_ENV === NodeEnv.Production && env.SWAGGER_ENABLED === true)
  @IsString()
  @MinLength(12, { message: 'SWAGGER_PASSWORD must be at least 12 characters' })
  @MaxLength(128)
  SWAGGER_PASSWORD?: string;

  @Transform(({ value }) => (value === undefined || value === '' ? 1 : Number(value)))
  @IsInt()
  @Min(0)
  @Max(5)
  TRUST_PROXY = 1;

  @Transform(({ value }) => (value === undefined || value === '' ? 60 : Number(value)))
  @IsInt()
  @Min(1)
  THROTTLE_TTL_SECONDS = 60;

  @Transform(({ value }) => (value === undefined || value === '' ? 120 : Number(value)))
  @IsInt()
  @Min(1)
  THROTTLE_LIMIT = 120;

  // ---------- Authentication ----------

  /** HMAC secret for access tokens. Random, at least 32 characters; never shared with the frontend. */
  @IsString()
  @MinLength(32, { message: 'JWT_ACCESS_SECRET must be at least 32 characters (use a random value)' })
  JWT_ACCESS_SECRET: string;

  @Transform(({ value }) => (value === undefined || value === '' ? 15 : Number(value)))
  @IsInt()
  @Min(1)
  @Max(60)
  JWT_ACCESS_TTL_MINUTES = 15;

  @Transform(({ value }) => (value === undefined || value === '' ? 30 : Number(value)))
  @IsInt()
  @Min(1)
  @Max(90)
  REFRESH_TOKEN_TTL_DAYS = 30;

  /** Hard session lifetime: refreshes never extend a session past this many days after login. */
  @Transform(({ value }) => (value === undefined || value === '' ? 90 : Number(value)))
  @IsInt()
  @Min(1)
  @Max(365)
  SESSION_MAX_DAYS = 90;

  /** The parent area locks after this many minutes without parent activity (password to unlock). */
  @Transform(({ value }) => (value === undefined || value === '' ? 5 : Number(value)))
  @IsInt()
  @Min(1)
  @Max(60)
  PARENT_IDLE_LOCK_MINUTES = 5;

  // ---------- Children ----------

  @Transform(({ value }) => (value === undefined || value === '' ? 20 : Number(value)))
  @IsInt()
  @Min(1)
  @Max(50)
  MAX_CHILDREN_PER_PARENT = 20;

  // ---------- Artworks ----------

  /**
   * Persistent directory for artwork images. Must be outside the deployment folder and public_html so
   * redeploys never delete uploads and files are never served statically. Required in production.
   */
  @ValidateIf((env: EnvironmentVariables) => env.NODE_ENV === NodeEnv.Production || !!env.ARTWORK_STORAGE_PATH)
  @IsString()
  @MinLength(2, { message: 'ARTWORK_STORAGE_PATH is required in production (absolute path outside the app folder)' })
  ARTWORK_STORAGE_PATH?: string;

  @Transform(({ value }) => (value === undefined || value === '' ? 10 : Number(value)))
  @IsInt()
  @Min(1)
  @Max(25)
  ARTWORK_MAX_UPLOAD_MB = 10;

  // ---------- Coloring World ----------

  /**
   * Persistent directory for coloring templates (models, previews, original SVGs). Like the artwork
   * folder: outside the app folder and public_html. Must not overlap ARTWORK_STORAGE_PATH. Required in production.
   */
  @ValidateIf((env: EnvironmentVariables) => env.NODE_ENV === NodeEnv.Production || !!env.COLORING_STORAGE_PATH)
  @IsString()
  @MinLength(2, { message: 'COLORING_STORAGE_PATH is required in production (absolute path outside the app folder)' })
  COLORING_STORAGE_PATH?: string;

  @Transform(({ value }) => (value === undefined || value === '' ? 300 : Number(value)))
  @IsInt()
  @Min(1)
  @Max(10000)
  ARTWORK_MAX_PER_CHILD = 300;

  @Transform(({ value }) => (value === undefined || value === '' ? 500 : Number(value)))
  @IsInt()
  @Min(1)
  @Max(100000)
  ARTWORK_MAX_MB_PER_PARENT = 500;

  /** Cap on all stored artwork bytes (protects the hosting disk quota). */
  @Transform(({ value }) => (value === undefined || value === '' ? 5120 : Number(value)))
  @IsInt()
  @Min(1)
  @Max(1000000)
  ARTWORK_STORAGE_MAX_MB = 5120;

  /** Images processed at the same time (each one can use ~100-200 MB of memory at the size limits). */
  @Transform(({ value }) => (value === undefined || value === '' ? 1 : Number(value)))
  @IsInt()
  @Min(1)
  @Max(4)
  IMAGE_PROCESSING_CONCURRENCY = 1;

  // ---------- Publication & closed beta ----------

  /** Publication requests one child can send per hour. */
  @Transform(({ value }) => (value === undefined || value === '' ? 5 : Number(value)))
  @IsInt()
  @Min(1)
  @Max(100)
  PUBLICATION_REQUESTS_PER_HOUR = 5;

  /**
   * Closed beta: registration (and the first login of older accounts) needs an invitation code.
   * Unset = required in production, not required elsewhere.
   */
  @Transform(toBoolean)
  @IsOptional()
  @IsBoolean()
  INVITE_CODE_REQUIRED?: boolean;

  /**
   * Comma-separated scrypt hashes of the valid invitation codes (`npm run invite:hash`). Only hashes
   * live on the server; rotating codes = change this value and restart the app (no new APK).
   */
  @ValidateIf(
    (env: EnvironmentVariables) =>
      !!env.INVITE_CODE_HASHES || (env.NODE_ENV === NodeEnv.Production && env.INVITE_CODE_REQUIRED !== false),
  )
  @IsString()
  @Matches(/^\s*\$scrypt\$v=1\$\S+(\s*,\s*\$scrypt\$v=1\$\S+)*\s*$/, {
    message: 'INVITE_CODE_HASHES must be a comma-separated list of hashes from `npm run invite:hash`',
  })
  INVITE_CODE_HASHES?: string;

  /** sha256 (hex) of the operator key for the /operator endpoints (`npm run operator:key`). Unset = disabled. */
  @IsOptional()
  @IsString()
  @Matches(/^[a-f0-9]{64}$/, { message: 'OPERATOR_KEY_HASH must be 64 lowercase hex characters' })
  OPERATOR_KEY_HASH?: string;

  // ---------- Email (password reset codes, account deletion notices) ----------

  /**
   * SMTP server of the hosting mailbox (cPanel: mail.<domain>). Unset = no email: password reset answers
   * 503 email_unavailable in production; tests and local development keep messages in memory.
   */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9.-]{1,253}$/, { message: 'SMTP_HOST must be a host name' })
  SMTP_HOST?: string;

  @Transform(({ value }) => (value === undefined || value === '' ? 465 : Number(value)))
  @IsInt()
  @Min(1)
  @Max(65535)
  SMTP_PORT = 465;

  /** TLS from the start (port 465). false = STARTTLS on 587 (still required, never plain text). */
  @Transform(toBoolean)
  @IsOptional()
  @IsBoolean()
  SMTP_SECURE?: boolean;

  @ValidateIf((env: EnvironmentVariables) => !!env.SMTP_HOST)
  @IsString()
  @MaxLength(254)
  SMTP_USER?: string;

  @ValidateIf((env: EnvironmentVariables) => !!env.SMTP_HOST)
  @IsString()
  @MaxLength(256)
  SMTP_PASSWORD?: string;

  /** Sender, e.g. "عالم الإبداع <mailbox@moatazhelwa.com>" (must be the SMTP mailbox or allowed by it). */
  @ValidateIf((env: EnvironmentVariables) => !!env.SMTP_HOST)
  @IsString()
  @MaxLength(320)
  MAIL_FROM?: string;

  @IsString()
  @Matches(/^[\w.:-]{3,64}$/)
  JWT_ISSUER = 'creativity-world-api';

  @IsString()
  @Matches(/^[\w.:-]{3,64}$/)
  JWT_AUDIENCE = 'creativity-world-app';
}

const ENV_KEYS: readonly (keyof EnvironmentVariables)[] = [
  'NODE_ENV',
  'PORT',
  'MONGODB_URI',
  'MONGODB_DB_NAME',
  'API_BASE_PATH',
  'CORS_ORIGINS',
  'SWAGGER_ENABLED',
  'SWAGGER_USER',
  'SWAGGER_PASSWORD',
  'TRUST_PROXY',
  'THROTTLE_TTL_SECONDS',
  'THROTTLE_LIMIT',
  'JWT_ACCESS_SECRET',
  'JWT_ACCESS_TTL_MINUTES',
  'REFRESH_TOKEN_TTL_DAYS',
  'SESSION_MAX_DAYS',
  'PARENT_IDLE_LOCK_MINUTES',
  'MAX_CHILDREN_PER_PARENT',
  'ARTWORK_STORAGE_PATH',
  'ARTWORK_MAX_UPLOAD_MB',
  'COLORING_STORAGE_PATH',
  'ARTWORK_MAX_PER_CHILD',
  'ARTWORK_MAX_MB_PER_PARENT',
  'ARTWORK_STORAGE_MAX_MB',
  'IMAGE_PROCESSING_CONCURRENCY',
  'PUBLICATION_REQUESTS_PER_HOUR',
  'INVITE_CODE_REQUIRED',
  'INVITE_CODE_HASHES',
  'OPERATOR_KEY_HASH',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'MAIL_FROM',
  'JWT_ISSUER',
  'JWT_AUDIENCE',
];

/**
 * ConfigModule validator. Only the variables above are read (the rest of process.env is ignored).
 * Error messages name the variables only, never their values, so secrets don't end up in hosting logs.
 */
export function validateEnv(raw: Record<string, unknown>): EnvironmentVariables {
  const present = Object.fromEntries(
    ENV_KEYS.map((key) => [key, raw[key]]).filter(([, value]) => value !== undefined && value !== ''),
  );
  const env = plainToInstance(EnvironmentVariables, present, { exposeDefaultValues: true });
  const errors = validateSync(env, { whitelist: true, forbidUnknownValues: true });
  if (errors.length > 0) {
    const details = errors.map((e) => `${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`);
    const hint =
      env.NODE_ENV === NodeEnv.Production
        ? 'Set the variables in cPanel → Setup Node.js App → Environment variables, then restart.'
        : 'Local development: copy backend/.env.example to backend/.env and fill in the values.';
    throw new Error(`Invalid environment configuration:\n- ${details.join('\n- ')}\n${hint}`);
  }
  return env;
}
