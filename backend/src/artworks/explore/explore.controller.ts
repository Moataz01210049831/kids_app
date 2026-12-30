import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import type { AccountPrincipal, ChildPrincipal } from '../../auth/auth.types';
import { CurrentAccount, CurrentChild, Roles } from '../../auth/decorators';
import type { ReactionType } from '../artwork.schema';
import { artworkNotFound } from '../artworks.service';
import {
  BlockedArtistDto,
  ExploreArtworkDto,
  ExplorePageDto,
  ExploreQuery,
  ExploreReactionsDto,
  ReportDto,
  ReportResultDto,
} from '../dto/artwork.dto';
import { ArtworkSocialService } from '../social/artwork-social.service';

import { ExploreService } from './explore.service';
import { ReactionTypePipe } from './reaction-type.pipe';

const MINUTE = 60_000;
/** Shared images too: never kept by shared caches or the browser's disk cache. */
const IMAGE_CACHE = 'private, no-store';

/**
 * Explore for children: published artworks of all families. Every request decides access again from
 * the current records, so unpublishing, emergency removal or deactivating the artist takes effect at
 * the next request (404). Images already shown on a device can't be taken back remotely.
 */
@ApiTags('explore (child)')
@ApiBearerAuth()
@Roles('child')
@Controller('explore/artworks')
export class ExploreController {
  constructor(
    private readonly explore: ExploreService,
    private readonly social: ArtworkSocialService,
  ) {}

  @Get()
  @ApiOkResponse({ type: ExplorePageDto })
  feed(@CurrentChild() child: ChildPrincipal, @Query() query: ExploreQuery): Promise<ExplorePageDto> {
    return this.explore.feed(child, query);
  }

  @Get(':id')
  @ApiOkResponse({ type: ExploreArtworkDto })
  @ApiNotFoundResponse({ description: 'artwork_not_found (also when not published any more)' })
  details(@CurrentChild() child: ChildPrincipal, @Param('id') id: string): Promise<ExploreArtworkDto> {
    return this.explore.details(child, id);
  }

  @Get(':id/image')
  @Throttle({ default: { limit: 300, ttl: MINUTE } })
  @Header('Cache-Control', IMAGE_CACHE)
  @Header('Vary', 'Authorization')
  @ApiProduces('image/webp')
  @ApiNotFoundResponse({ description: 'artwork_not_found / artwork_image_missing' })
  image(@CurrentChild() child: ChildPrincipal, @Param('id') id: string): Promise<StreamableFile> {
    return this.explore.openImage(child, id, 'image');
  }

  @Get(':id/thumbnail')
  @Throttle({ default: { limit: 600, ttl: MINUTE } })
  @Header('Cache-Control', IMAGE_CACHE)
  @Header('Vary', 'Authorization')
  @ApiProduces('image/webp')
  @ApiNotFoundResponse({ description: 'artwork_not_found / artwork_image_missing' })
  thumbnail(@CurrentChild() child: ChildPrincipal, @Param('id') id: string): Promise<StreamableFile> {
    return this.explore.openImage(child, id, 'thumbnail');
  }

  @Put(':id/reactions/:type')
  @Throttle({ default: { limit: 60, ttl: MINUTE } })
  @ApiOkResponse({ type: ExploreReactionsDto, description: 'Idempotent: a second identical reaction changes nothing' })
  @ApiForbiddenResponse({ description: 'own_artwork' })
  @ApiNotFoundResponse({ description: 'artwork_not_found' })
  async react(
    @CurrentChild() child: ChildPrincipal,
    @Param('id') id: string,
    @Param('type', ReactionTypePipe) type: ReactionType,
  ): Promise<ExploreReactionsDto> {
    return (await this.social.addReaction(child, id, type)) ?? Promise.reject(artworkNotFound());
  }

  @Delete(':id/reactions/:type')
  @Throttle({ default: { limit: 60, ttl: MINUTE } })
  @ApiOkResponse({ type: ExploreReactionsDto })
  @ApiNotFoundResponse({ description: 'artwork_not_found' })
  async unreact(
    @CurrentChild() child: ChildPrincipal,
    @Param('id') id: string,
    @Param('type', ReactionTypePipe) type: ReactionType,
  ): Promise<ExploreReactionsDto> {
    return (await this.social.removeReaction(child, id, type)) ?? Promise.reject(artworkNotFound());
  }

  @Post(':id/report')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiOkResponse({ type: ReportResultDto })
  @ApiForbiddenResponse({ description: 'own_artwork' })
  @ApiNotFoundResponse({ description: 'artwork_not_found' })
  async report(
    @CurrentChild() child: ChildPrincipal,
    @Param('id') id: string,
    @Body() body: ReportDto,
  ): Promise<ReportResultDto> {
    return (await this.social.report(child, id, body.reason)) ?? Promise.reject(artworkNotFound());
  }

  @Post(':id/hide')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Not shown in this child’s feed any more' })
  async hide(@CurrentChild() child: ChildPrincipal, @Param('id') id: string): Promise<void> {
    const artwork = await this.social.findShared(id, child);
    if (!artwork) throw artworkNotFound();
    await this.social.hide(child, artwork._id);
  }

  @Post(':id/report-artist')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiOkResponse({
    type: ReportResultDto,
    description: 'Reports the artist of this artwork; all their artworks are hidden from the reporter',
  })
  @ApiForbiddenResponse({ description: 'own_artwork' })
  @ApiNotFoundResponse({ description: 'artwork_not_found' })
  async reportArtist(
    @CurrentChild() child: ChildPrincipal,
    @Param('id') id: string,
    @Body() body: ReportDto,
  ): Promise<ReportResultDto> {
    return (await this.social.reportArtist(child, id, body.reason)) ?? Promise.reject(artworkNotFound());
  }

  /** Only the parent can lift this (parent settings): a child can't undo it by accident. */
  @Post(':id/hide-artist')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 30, ttl: MINUTE } })
  @ApiNoContentResponse({ description: 'No artwork of this artist is shown to this child any more' })
  @ApiForbiddenResponse({ description: 'own_artwork' })
  @ApiNotFoundResponse({ description: 'artwork_not_found' })
  async hideArtist(@CurrentChild() child: ChildPrincipal, @Param('id') id: string): Promise<void> {
    if (!(await this.social.blockArtist(child, id))) throw artworkNotFound();
  }

  @Delete(':id/hide')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async unhide(@CurrentChild() child: ChildPrincipal, @Param('id') id: string): Promise<void> {
    await this.social.unhide(child, id);
  }
}

/** The parent's list of artists their children hid, and lifting one (unlocked parent token). */
@ApiTags('explore (parent)')
@ApiBearerAuth()
@Controller('blocked-artists')
export class ParentBlockedArtistsController {
  constructor(private readonly social: ArtworkSocialService) {}

  @Get()
  @ApiOkResponse({ type: BlockedArtistDto, isArray: true })
  list(@CurrentAccount() account: AccountPrincipal): Promise<BlockedArtistDto[]> {
    return this.social.blocksForParent(account.userId);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'The child sees this artist in Explore again' })
  @ApiNotFoundResponse({ description: 'block_not_found' })
  async remove(@CurrentAccount() account: AccountPrincipal, @Param('id') id: string): Promise<void> {
    await this.social.unblockForParent(account.userId, id);
  }
}
