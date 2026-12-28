import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';

import { OperatorKeyGuard } from '../artworks/operator/operator-key.guard';
import { Public } from '../auth/decorators';

import { parseVersion } from './coloring.controller';
import {
  CreateColoringTemplateDto,
  CreateColoringVersionDto,
  OperatorColoringListQuery,
  SetCurrentVersionDto,
  UpdateColoringTemplateDto,
  ValidateSvgQuery,
} from './coloring.dto';
import { ColoringService, type UploadedSvg } from './coloring.service';
import { SVG_MAX_BYTES } from './svg/convert-template';

const MINUTE = 60_000;
/** One SVG file and a few short text fields; multer stops reading past the size limit. */
const SVG_UPLOAD = FileInterceptor('svg', {
  limits: { fileSize: SVG_MAX_BYTES, files: 1, fields: 10, parts: 11, fieldSize: 1024 },
});

/**
 * Template management for the operator (Postman or `npm run coloring:upload`; no dashboard).
 * Needs X-Operator-Key; without it every route answers 404. There is no delete: versions stay so
 * drafts on devices keep working; hide a template with /deactivate instead.
 */
@ApiExcludeController()
@Public()
@UseGuards(OperatorKeyGuard)
@Throttle({ default: { limit: 60, ttl: MINUTE } })
@Controller('operator/coloring')
export class ColoringOperatorController {
  constructor(private readonly coloring: ColoringService) {}

  /** Checks an SVG without saving it: the report, or (?preview=true) the preview image. */
  @Post('validate')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(SVG_UPLOAD)
  async validate(
    @UploadedFile() file: UploadedSvg | undefined,
    @Query() query: ValidateSvgQuery,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { report, preview } = await this.coloring.validate(file);
    if (query.preview && preview) {
      response.setHeader('Cache-Control', 'no-store');
      return new StreamableFile(preview, { type: 'image/webp', length: preview.length });
    }
    return report;
  }

  @Post('templates')
  @UseInterceptors(SVG_UPLOAD)
  create(@UploadedFile() file: UploadedSvg | undefined, @Body() body: CreateColoringTemplateDto) {
    return this.coloring.create(file, body);
  }

  @Get('templates')
  list(@Query() query: OperatorColoringListQuery) {
    return this.coloring.operatorList(query);
  }

  @Get('templates/:slug')
  get(@Param('slug') slug: string) {
    return this.coloring.operatorGet(slug);
  }

  @Patch('templates/:slug')
  update(@Param('slug') slug: string, @Body() body: UpdateColoringTemplateDto) {
    return this.coloring.update(slug, body);
  }

  @Post('templates/:slug/versions')
  @UseInterceptors(SVG_UPLOAD)
  addVersion(
    @Param('slug') slug: string,
    @UploadedFile() file: UploadedSvg | undefined,
    @Body() body: CreateColoringVersionDto,
  ) {
    return this.coloring.addVersion(slug, file, body.makeCurrent ?? true);
  }

  @Post('templates/:slug/current')
  @HttpCode(HttpStatus.OK)
  setCurrent(@Param('slug') slug: string, @Body() body: SetCurrentVersionDto) {
    return this.coloring.setCurrent(slug, body.version);
  }

  @Post('templates/:slug/activate')
  @HttpCode(HttpStatus.OK)
  activate(@Param('slug') slug: string) {
    return this.coloring.setActive(slug, true);
  }

  @Post('templates/:slug/deactivate')
  @HttpCode(HttpStatus.OK)
  deactivate(@Param('slug') slug: string) {
    return this.coloring.setActive(slug, false);
  }

  @Get('templates/:slug/versions/:version/preview')
  @Header('Cache-Control', 'no-store')
  async preview(@Param('slug') slug: string, @Param('version') version: string): Promise<StreamableFile> {
    const file = await this.coloring.previewFile(slug, parseVersion(version));
    return new StreamableFile(file, { type: 'image/webp', length: file.length });
  }

  @Get('templates/:slug/versions/:version/model')
  @Header('Cache-Control', 'no-store')
  async model(@Param('slug') slug: string, @Param('version') version: string): Promise<StreamableFile> {
    const file = await this.coloring.modelFile(slug, parseVersion(version));
    return new StreamableFile(file, { type: 'application/json; charset=utf-8', length: file.length });
  }
}
