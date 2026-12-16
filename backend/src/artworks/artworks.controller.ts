import {
  Body,
  Controller,
  Delete,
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
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiPayloadTooLargeResponse,
  ApiProduces,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';

import type { AccountPrincipal, ChildPrincipal } from '../auth/auth.types';
import { CurrentAccount, CurrentChild, Roles } from '../auth/decorators';

import { ArtworksService, toArtworkDto, type UploadedImageFile } from './artworks.service';
import {
  ArtworkDto,
  ArtworkPageDto,
  ArtworkUsageDto,
  CreateArtworkDto,
  CreateArtworkMultipartDto,
  ListArtworksQuery,
  ParentListArtworksQuery,
  UpdateArtworkDto,
} from './dto/artwork.dto';

const MINUTE = 60_000;
/** Private images: never cached by shared caches or kept on disk by the browser. */
const IMAGE_CACHE = 'private, no-store';

/** The active child's own artworks (child token). Siblings never see each other's artworks. */
@ApiTags('artworks (child)')
@ApiBearerAuth()
@Roles('child')
@Controller('child-session/artworks')
export class ChildArtworksController {
  constructor(private readonly artworks: ArtworksService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 10 * MINUTE } })
  @UseInterceptors(FileInterceptor('image'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: CreateArtworkMultipartDto })
  @ApiCreatedResponse({ type: ArtworkDto, description: 'Created (private)' })
  @ApiOkResponse({ type: ArtworkDto, description: 'Retry of an earlier upload with the same clientUploadId' })
  @ApiPayloadTooLargeResponse({ description: 'File too large (code: payload_too_large)' })
  @ApiUnsupportedMediaTypeResponse({ description: 'unsupported_image_type / image_type_mismatch' })
  @ApiUnprocessableEntityResponse({ description: 'corrupt_image / image_dimensions' })
  @ApiConflictResponse({ description: 'quota_exceeded (scope: child, parent or storage) / child_inactive' })
  @ApiServiceUnavailableResponse({ description: 'server_busy (Retry-After) / storage_unavailable' })
  async upload(
    @CurrentChild() child: ChildPrincipal,
    @Body() body: CreateArtworkDto,
    @UploadedFile() file: UploadedImageFile | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ArtworkDto> {
    const { artwork, created } = await this.artworks.upload(
      { parentId: child.parentId, childId: child.childId },
      body,
      file,
    );
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return artwork;
  }

  @Get()
  @ApiOkResponse({ type: ArtworkPageDto, description: 'Newest first' })
  list(@CurrentChild() child: ChildPrincipal, @Query() query: ListArtworksQuery): Promise<ArtworkPageDto> {
    return this.artworks.list(scopeOf(child), query.cursor, query.limit);
  }

  @Get(':id')
  @ApiOkResponse({ type: ArtworkDto })
  @ApiNotFoundResponse({ description: 'artwork_not_found (also for artworks of other children)' })
  async get(@CurrentChild() child: ChildPrincipal, @Param('id') id: string): Promise<ArtworkDto> {
    return toArtworkDto(await this.artworks.get(scopeOf(child), id));
  }

  @Patch(':id')
  @ApiOkResponse({ type: ArtworkDto })
  @ApiNotFoundResponse({ description: 'artwork_not_found' })
  async update(
    @CurrentChild() child: ChildPrincipal,
    @Param('id') id: string,
    @Body() body: UpdateArtworkDto,
  ): Promise<ArtworkDto> {
    return toArtworkDto(await this.artworks.update(scopeOf(child), id, body));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Deleted with its files' })
  @ApiNotFoundResponse({ description: 'artwork_not_found' })
  async remove(@CurrentChild() child: ChildPrincipal, @Param('id') id: string): Promise<void> {
    await this.artworks.remove(scopeOf(child), id);
  }

  @Get(':id/image')
  @Header('Cache-Control', IMAGE_CACHE)
  @ApiProduces('image/webp')
  @ApiOkResponse({ description: 'The artwork image (WebP)' })
  @ApiNotFoundResponse({ description: 'artwork_not_found / artwork_image_missing' })
  image(@CurrentChild() child: ChildPrincipal, @Param('id') id: string): Promise<StreamableFile> {
    return this.artworks.openImage(scopeOf(child), id, 'image');
  }

  @Get(':id/thumbnail')
  @Header('Cache-Control', IMAGE_CACHE)
  @ApiProduces('image/webp')
  @ApiOkResponse({ description: 'The thumbnail (WebP)' })
  @ApiNotFoundResponse({ description: 'artwork_not_found / artwork_image_missing' })
  thumbnail(@CurrentChild() child: ChildPrincipal, @Param('id') id: string): Promise<StreamableFile> {
    return this.artworks.openImage(scopeOf(child), id, 'thumbnail');
  }
}

/** The parent's view of their own children's artworks (unlocked parent token). */
@ApiTags('artworks (parent)')
@ApiBearerAuth()
@Controller('artworks')
export class ParentArtworksController {
  constructor(private readonly artworks: ArtworksService) {}

  @Get()
  @ApiOkResponse({ type: ArtworkPageDto, description: 'Newest first, all children or one child' })
  @ApiNotFoundResponse({ description: 'child_not_found (childId is not one of yours)' })
  async list(
    @CurrentAccount() account: AccountPrincipal,
    @Query() query: ParentListArtworksQuery,
  ): Promise<ArtworkPageDto> {
    if (query.childId) await this.artworks.assertChildOf(query.childId, account.userId);
    return this.artworks.list(
      { parentId: account.userId, childId: query.childId },
      query.cursor,
      query.limit,
      query.state,
    );
  }

  @Get('usage')
  @ApiOkResponse({ type: ArtworkUsageDto, description: 'Storage used by the account and by each child' })
  usage(@CurrentAccount() account: AccountPrincipal): Promise<ArtworkUsageDto> {
    return this.artworks.usage(account.userId);
  }

  @Get(':id')
  @ApiOkResponse({ type: ArtworkDto })
  @ApiNotFoundResponse({ description: 'artwork_not_found' })
  async get(@CurrentAccount() account: AccountPrincipal, @Param('id') id: string): Promise<ArtworkDto> {
    return toArtworkDto(await this.artworks.get({ parentId: account.userId }, id));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Deleted with its files' })
  @ApiNotFoundResponse({ description: 'artwork_not_found' })
  async remove(@CurrentAccount() account: AccountPrincipal, @Param('id') id: string): Promise<void> {
    await this.artworks.remove({ parentId: account.userId }, id);
  }

  @Get(':id/image')
  @Header('Cache-Control', IMAGE_CACHE)
  @ApiProduces('image/webp')
  @ApiOkResponse({ description: 'The artwork image (WebP)' })
  @ApiNotFoundResponse({ description: 'artwork_not_found / artwork_image_missing' })
  image(@CurrentAccount() account: AccountPrincipal, @Param('id') id: string): Promise<StreamableFile> {
    return this.artworks.openImage({ parentId: account.userId }, id, 'image');
  }

  @Get(':id/thumbnail')
  @Header('Cache-Control', IMAGE_CACHE)
  @ApiProduces('image/webp')
  @ApiOkResponse({ description: 'The thumbnail (WebP)' })
  @ApiNotFoundResponse({ description: 'artwork_not_found / artwork_image_missing' })
  thumbnail(@CurrentAccount() account: AccountPrincipal, @Param('id') id: string): Promise<StreamableFile> {
    return this.artworks.openImage({ parentId: account.userId }, id, 'thumbnail');
  }
}

function scopeOf(child: ChildPrincipal) {
  return { parentId: child.parentId, childId: child.childId };
}
