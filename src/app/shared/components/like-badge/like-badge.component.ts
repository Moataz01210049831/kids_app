import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IonIcon } from '@ionic/angular';

/** White pill with a heart and the number of reactions (artwork cards, featured card). */
@Component({
  selector: 'app-like-badge',
  imports: [IonIcon],
  template: `
    <ion-icon name="heart" aria-hidden="true" />
    <span>{{ count() }}</span>
    <span class="sr-only">تشجيع</span>
  `,
  styleUrl: './like-badge.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.liked]': 'liked()' },
})
export class LikeBadgeComponent {
  readonly count = input.required<number>();
  readonly liked = input(false);
}
