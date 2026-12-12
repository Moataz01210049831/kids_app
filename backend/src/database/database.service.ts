import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection } from '@nestjs/mongoose';
import { ConnectionStates } from 'mongoose';
import type { Connection } from 'mongoose';

import type { EnvironmentVariables } from '../config/env.validation';

import { mongoConnectOptions } from './mongo-options';

@Injectable()
export class DatabaseService {
  private readonly logger = new Logger(DatabaseService.name);
  private reconnecting: Promise<unknown> | null = null;

  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  /**
   * True when MongoDB answers a ping within `timeoutMs`.
   * Mongoose does not retry a failed *initial* connection, so a disconnected connection is reopened
   * here; the API then recovers on its own once Atlas is reachable again.
   */
  async ping(timeoutMs: number): Promise<boolean> {
    this.reconnectIfIdle();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('ping timeout')), timeoutMs);
    });
    try {
      await Promise.race([this.connection.asPromise().then((conn) => conn.db?.admin().ping()), timeout]);
      return this.connection.readyState === ConnectionStates.connected;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  private reconnectIfIdle(): void {
    if (this.connection.readyState !== ConnectionStates.disconnected || this.reconnecting) return;
    const config = this.config;
    this.logger.log('Reconnecting to MongoDB');
    this.reconnecting = this.connection
      .openUri(config.get('MONGODB_URI', { infer: true }), mongoConnectOptions(config))
      .catch((error: Error) => this.logger.warn(`MongoDB reconnect failed: ${error.name}`))
      .finally(() => {
        this.reconnecting = null;
      });
  }
}
