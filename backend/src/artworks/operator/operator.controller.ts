import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';

import { Public } from '../../auth/decorators';
import { Artwork } from '../artwork.schema';
import { artworkNotFound, ArtworksService, toPublicationDto } from '../artworks.service';
import { OperatorRemoveDto, OperatorReportsQuery } from '../dto/artwork.dto';
import { PublicationService } from '../publication/publication.service';
import { ArtworkSocialService } from '../social/artwork-social.service';

import { OperatorKeyGuard } from './operator-key.guard';

const MINUTE = 60_000;

/**
 * Safety tools for the operator during the closed beta: list reported artworks, look at one, and
 * remove it from Explore for good (or lift that). Hidden from Swagger. No personal data of families:
 * only the artwork, its state and the artist's nickname.
 */
@ApiExcludeController()
@Public()
@UseGuards(OperatorKeyGuard)
@Throttle({ default: { limit: 30, ttl: MINUTE } })
@Controller('operator')
export class OperatorController {
  constructor(
    @InjectModel(Artwork.name) private readonly artworks: Model<Artwork>,
    private readonly artworksService: ArtworksService,
    private readonly publication: PublicationService,
    private readonly social: ArtworkSocialService,
  ) {}

  @Get('reports')
  reports(@Query() query: OperatorReportsQuery) {
    return this.social.reportedArtworks(query.limit ?? 50);
  }

  /** Reported artists, with their shared artworks to review and remove with the routes below. */
  @Get('reports/artists')
  artistReports(@Query() query: OperatorReportsQuery) {
    return this.social.reportedArtists(query.limit ?? 50);
  }

  @Get('artworks/:id/image')
  @Header('Cache-Control', 'private, no-store')
  async image(@Param('id') id: string): Promise<StreamableFile> {
    if (!Types.ObjectId.isValid(id)) throw artworkNotFound();
    const artwork = await this.artworks.findById(id, { image: 1, thumbnail: 1, childId: 1, parentId: 1 }).lean().exec();
    if (!artwork) throw artworkNotFound();
    return this.artworksService.openStored(artwork, 'image');
  }

  @Post('artworks/:id/remove')
  @HttpCode(HttpStatus.OK)
  async remove(@Param('id') id: string, @Body() _body: OperatorRemoveDto) {
    const artwork = await this.publication.operatorRemove(id);
    return { id: artwork._id.toHexString(), publication: toPublicationDto(artwork.publication) };
  }

  @Post('artworks/:id/restore')
  @HttpCode(HttpStatus.OK)
  async restore(@Param('id') id: string) {
    const artwork = await this.publication.operatorRestore(id);
    return { id: artwork._id.toHexString(), publication: toPublicationDto(artwork.publication) };
  }
}
