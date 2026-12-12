import type { ConnectOptions } from 'mongoose';

import type { AppConfigService } from '../config/app-config';
import { NodeEnv } from '../config/env.validation';

/** Driver options verified on the production host (IPv4 + 20 s server selection), plus a small pool. */
export function mongoConnectOptions(config: AppConfigService): ConnectOptions {
  return {
    dbName: config.get('MONGODB_DB_NAME', { infer: true }),
    family: 4,
    serverSelectionTimeoutMS: 20_000,
    maxPoolSize: 5,
    minPoolSize: 0,
    // Indexes are created deliberately in production, not on every cold start.
    autoIndex: config.get('NODE_ENV', { infer: true }) !== NodeEnv.Production,
  };
}
