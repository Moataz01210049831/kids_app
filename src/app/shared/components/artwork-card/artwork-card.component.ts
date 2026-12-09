import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';

import { artworkRoute } from '../../../core/constants/app-brand';
import { avatarById } from '../../../core/constants/catalog';
import type { Artwork } from '../../../core/models';
import { LikeBadgeComponent } from '../like-badge/like-badge.component';

/** Grid card: drawing with likes + save, then title and "artist • age". Opens the artwork details. */
@Component({
  selector: 'app-artwork-card',
  imports: [RouterLink, IonIcon, LikeBadgeComponent],
  templateUrl: './artwork-card.component.html',
  styleUrl: './artwork-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ArtworkCardComponent {
  readonly artwork = input.required<Artwork>();
  readonly liked = input(false);
  readonly saved = input(false);
  readonly saveToggled = output<void>();

  protected readonly link = computed(() => artworkRoute(this.artwork().id));
  protected readonly avatar = computed(() => avatarById(this.artwork().artist.avatarId));
}
