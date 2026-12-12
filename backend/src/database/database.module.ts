import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';

import type { AppConfigService } from '../config/app-config';

import { DatabaseService } from './database.service';
import { mongoConnectOptions } from './mongo-options';

const logger = new Logger('Database');

/**
 * MongoDB Atlas via Mongoose. `lazyConnection` lets the API start even when Atlas is unreachable;
 * /health/ready reports the state and DatabaseService reconnects.
 */
@Global()
@Module({
  imports: [
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: AppConfigService) => ({
        uri: config.get('MONGODB_URI', { infer: true }),
        ...mongoConnectOptions(config),
        lazyConnection: true,
        onConnectionCreate: (connection: Connection) => {
          // Log state changes only; never the URI (it contains credentials).
          connection.on('connected', () => logger.log('MongoDB connected'));
          connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
          connection.on('error', (error: Error) => logger.error(`MongoDB error: ${error.name}`));
        },
      }),
    }),
  ],
  providers: [DatabaseService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
