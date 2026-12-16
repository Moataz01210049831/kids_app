import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { artworkRoute } from '../../../core/constants/app-brand';
import { avatarById } from '../../../core/constants/catalog';
import type { Artwork } from '../../../core/models';
import { ArtworkImageComponent } from '../artwork-image/artwork-image.component';
import { LikeBadgeComponent } from '../like-badge/like-badge.component';

/**
 * Explore grid card: the drawing with its reaction count, then the title and the artist's nickname
 * (never an age or any other detail). Opens the artwork details.
 */
@Component({
  selector: 'app-artwork-card',
  imports: [RouterLink, ArtworkImageComponent, LikeBadgeComponent],
  templateUrl: './artwork-card.component.html',
  styleUrl: './artwork-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ArtworkCardComponent {
  readonly artwork = input.required<Artwork>();

  protected readonly link = computed(() => artworkRoute(this.artwork().id));
  protected readonly avatar = computed(() => avatarById(this.artwork().artist.avatarId));
}
