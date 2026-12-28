import { Controller, Get, Header, Param, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiNotFoundResponse, ApiOkResponse, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { Roles } from '../auth/decorators';

import { ColoringLibraryPageDto, ColoringLibraryQuery } from './coloring.dto';
import { coloringNotFound, ColoringService } from './coloring.service';

const MINUTE = 60_000;
/** A version never changes once created, so devices may keep it for good. */
const IMMUTABLE = 'private, max-age=31536000, immutable';

/**
 * The coloring library for the signed-in family (child mode or the parent area). Templates are the
 * operator's content, not personal data; the original SVG files are never served.
 */
@ApiTags('coloring')
@ApiBearerAuth()
@Roles('child', 'parent')
@Throttle({ default: { limit: 120, ttl: MINUTE } })
@Controller('coloring/templates')
export class ColoringController {
  constructor(private readonly coloring: ColoringService) {}

  @Get()
  @Header('Cache-Control', 'private, no-cache')
  @ApiOkResponse({ type: ColoringLibraryPageDto, description: 'Visible templates (current version), in library order' })
  list(@Query() query: ColoringLibraryQuery): Promise<ColoringLibraryPageDto> {
    return this.coloring.library(query);
  }

  @Get(':slug/versions/:version/model')
  @Header('Cache-Control', IMMUTABLE)
  @ApiProduces('application/json')
  @ApiOkResponse({ description: 'The region model (schema 1). Also for hidden templates and older versions.' })
  @ApiNotFoundResponse({ description: 'coloring_template_not_found' })
  async model(@Param('slug') slug: string, @Param('version') version: string): Promise<StreamableFile> {
    const file = await this.coloring.modelFile(slug, parseVersion(version));
    return new StreamableFile(file, { type: 'application/json; charset=utf-8', length: file.length });
  }

  @Get(':slug/versions/:version/preview')
  @Header('Cache-Control', IMMUTABLE)
  @ApiProduces('image/webp')
  @ApiOkResponse({ description: 'Colored preview (WebP, 400×500)' })
  @ApiNotFoundResponse({ description: 'coloring_template_not_found (also when the version has no preview)' })
  async preview(@Param('slug') slug: string, @Param('version') version: string): Promise<StreamableFile> {
    const file = await this.coloring.previewFile(slug, parseVersion(version));
    return new StreamableFile(file, { type: 'image/webp', length: file.length });
  }
}

export function parseVersion(value: string): number {
  if (!/^[1-9]\d{0,5}$/.test(value)) throw coloringNotFound();
  return Number(value);
}
