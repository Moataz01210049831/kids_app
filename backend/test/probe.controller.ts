import { Body, Controller, Get, Post } from '@nestjs/common';
import { IsString, Length } from 'class-validator';

import { Public, Roles } from '../src/auth/decorators';

class ProbeDto {
  @IsString()
  @Length(1, 10)
  name: string;
}

/** Test-only routes to exercise validation, error handling and rate limiting. */
@Public()
@Controller('probe')
export class ProbeController {
  @Post()
  echo(@Body() body: ProbeDto): ProbeDto {
    return body;
  }

  @Get('crash')
  crash(): never {
    throw new Error('E11000 duplicate key in mongodb+srv://admin:hunter2@cluster0');
  }

  @Get('limited')
  limited(): { ok: true } {
    return { ok: true };
  }
}

/** Authenticated test routes for role checks. */
@Controller('probe-auth')
export class AuthProbeController {
  /** No @Roles: parents only by default. */
  @Get('default')
  parentOnly(): { ok: true } {
    return { ok: true };
  }

  @Get('moderator')
  @Roles('moderator')
  moderatorOnly(): { ok: true } {
    return { ok: true };
  }
}
