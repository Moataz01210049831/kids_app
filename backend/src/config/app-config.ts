import { ConfigService } from '@nestjs/config';

import { EnvironmentVariables, NodeEnv } from './env.validation';

export type AppConfigService = ConfigService<EnvironmentVariables, true>;

/** Typed, derived settings used while bootstrapping the HTTP app. */
export interface HttpSettings {
  isProduction: boolean;
  basePath: string;
  corsOrigins: string[];
  trustProxy: number;
  swagger: { enabled: boolean; user?: string; password?: string };
}

export function httpSettings(config: AppConfigService): HttpSettings {
  const isProduction = config.get('NODE_ENV', { infer: true }) === NodeEnv.Production;
  const swaggerEnabled = config.get('SWAGGER_ENABLED', { infer: true }) ?? !isProduction;
  return {
    isProduction,
    basePath: config.get('API_BASE_PATH', { infer: true }),
    corsOrigins: config
      .get('CORS_ORIGINS', { infer: true })
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter((origin) => origin.length > 0),
    trustProxy: config.get('TRUST_PROXY', { infer: true }),
    swagger: {
      enabled: swaggerEnabled,
      user: config.get('SWAGGER_USER', { infer: true }),
      password: config.get('SWAGGER_PASSWORD', { infer: true }),
    },
  };
}
