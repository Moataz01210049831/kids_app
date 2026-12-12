import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';

import { Public } from '../auth/decorators';
import { DatabaseService } from '../database/database.service';

import { HealthStatusDto, ReadinessStatusDto } from './health.dto';

const PING_TIMEOUT_MS = 3_000;

@ApiTags('health')
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  /** Liveness: the process is up. Does not touch the database. */
  @Get()
  @ApiOkResponse({ type: HealthStatusDto })
  live(): HealthStatusDto {
    return { status: 'ok', uptimeSeconds: Math.round(process.uptime()) };
  }

  /** Readiness: MongoDB answers a ping within 3 seconds. */
  @Get('ready')
  @ApiOkResponse({ type: ReadinessStatusDto })
  @ApiServiceUnavailableResponse({ description: 'Database not reachable' })
  async ready(): Promise<ReadinessStatusDto> {
    if (await this.database.ping(PING_TIMEOUT_MS)) return { status: 'ok', database: 'up' };
    throw new ServiceUnavailableException('Database not reachable');
  }
}
