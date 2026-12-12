import { Body, Controller, Get, Post } from '@nestjs/common';
import { IsString, Length } from 'class-validator';

class ProbeDto {
  @IsString()
  @Length(1, 10)
  name: string;
}

/** Test-only routes to exercise validation, error handling and rate limiting. */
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
