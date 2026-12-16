import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';

import { ArtworkStorage } from '../artworks/storage/artwork-storage';
import { Public } from '../auth/decorators';
import { DatabaseService } from '../database/database.service';

import { HealthStatusDto, ReadinessStatusDto } from './health.dto';

const PING_TIMEOUT_MS = 3_000;

@ApiTags('health')
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly database: DatabaseService,
    private readonly storage: ArtworkStorage,
  ) {}

  /** Liveness: the process is up. Does not touch the database. */
  @Get()
  @ApiOkResponse({ type: HealthStatusDto })
  live(): HealthStatusDto {
    return { status: 'ok', uptimeSeconds: Math.round(process.uptime()) };
  }

  /** Readiness: MongoDB answers a ping within 3 seconds and the artwork storage folder is writable. */
  @Get('ready')
  @ApiOkResponse({ type: ReadinessStatusDto })
  @ApiServiceUnavailableResponse({ description: 'Database not reachable, or artwork storage not writable' })
  async ready(): Promise<ReadinessStatusDto> {
    if (!(await this.database.ping(PING_TIMEOUT_MS))) throw new ServiceUnavailableException('Database not reachable');
    if (!this.storage.isReady()) throw new ServiceUnavailableException('Artwork storage not writable');
    return { status: 'ok', database: 'up', storage: 'up' };
  }
}
