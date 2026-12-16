import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import type { AccountPrincipal, ChildPrincipal } from '../../auth/auth.types';
import { CurrentAccount, CurrentChild, Roles } from '../../auth/decorators';
import { toArtworkDto } from '../artworks.service';
import { ApproveDto, ArtworkDto, PublicationEventDto, PublicationSummaryDto, RejectDto } from '../dto/artwork.dto';

import { PublicationService } from './publication.service';

const MINUTE = 60_000;

/** The child asks to share an artwork in Explore (or takes the request back). */
@ApiTags('publication (child)')
@ApiBearerAuth()
@Roles('child')
@Controller('child-session/artworks/:id/publication-request')
export class ChildPublicationController {
  constructor(private readonly publication: PublicationService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: MINUTE } })
  @ApiOkResponse({ type: ArtworkDto, description: 'Now pending: waits for the parent' })
  @ApiNotFoundResponse({ description: 'artwork_not_found' })
  @ApiConflictResponse({ description: 'invalid_state / publication_blocked (with state)' })
  @ApiTooManyRequestsResponse({ description: 'publication_rate_limited (retryAfterSeconds)' })
  async request(@CurrentChild() child: ChildPrincipal, @Param('id') id: string): Promise<ArtworkDto> {
    return toArtworkDto(await this.publication.request(child, id));
  }

  @Delete()
  @ApiOkResponse({ type: ArtworkDto, description: 'Back to private' })
  @ApiConflictResponse({ description: 'invalid_state (not pending)' })
  async withdraw(@CurrentChild() child: ChildPrincipal, @Param('id') id: string): Promise<ArtworkDto> {
    return toArtworkDto(await this.publication.withdraw(child, id));
  }
}

/**
 * The parent's decisions. Each one names the revision and content version it was made on; a decision
 * on anything older is refused (409 stale_decision / content_changed) and changes nothing.
 */
@ApiTags('publication (parent)')
@ApiBearerAuth()
@Controller('artworks')
export class ParentPublicationController {
  constructor(private readonly publication: PublicationService) {}

  @Get('summary/publication')
  @ApiOkResponse({ type: PublicationSummaryDto })
  summary(@CurrentAccount() account: AccountPrincipal): Promise<PublicationSummaryDto> {
    return this.publication.summary(account.userId);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: ArtworkDto, description: 'Published in Explore now' })
  @ApiConflictResponse({
    description: 'stale_decision / content_changed / invalid_state / publication_blocked / child_inactive',
  })
  async approve(
    @CurrentAccount() account: AccountPrincipal,
    @Param('id') id: string,
    @Body() body: ApproveDto,
  ): Promise<ArtworkDto> {
    return toArtworkDto(await this.publication.approve(account, id, body));
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: ArtworkDto })
  @ApiConflictResponse({ description: 'stale_decision / content_changed / invalid_state' })
  async reject(
    @CurrentAccount() account: AccountPrincipal,
    @Param('id') id: string,
    @Body() body: RejectDto,
  ): Promise<ArtworkDto> {
    return toArtworkDto(await this.publication.reject(account, id, body));
  }

  @Post(':id/unpublish')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: ArtworkDto, description: 'Out of Explore at once' })
  @ApiConflictResponse({ description: 'invalid_state (not published)' })
  async unpublish(@CurrentAccount() account: AccountPrincipal, @Param('id') id: string): Promise<ArtworkDto> {
    return toArtworkDto(await this.publication.unpublish(account, id));
  }

  @Get(':id/history')
  @ApiOkResponse({ type: [PublicationEventDto], description: 'Oldest first (last 100)' })
  history(@CurrentAccount() account: AccountPrincipal, @Param('id') id: string): Promise<PublicationEventDto[]> {
    return this.publication.history(account, id);
  }
}
