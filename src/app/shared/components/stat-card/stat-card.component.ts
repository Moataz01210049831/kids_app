import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IonIcon } from '@ionic/angular';

/** Number tile for dashboards: icon, big value, label. */
@Component({
  selector: 'app-stat-card',
  imports: [IonIcon],
  template: `
    <ion-icon class="icon" [name]="icon()" aria-hidden="true" />
    <span class="value">{{ value() }}</span>
    <span class="label">{{ label() }}</span>
  `,
  styleUrl: './stat-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': '"tone-" + tone()' },
})
export class StatCardComponent {
  readonly icon = input.required<string>();
  readonly value = input.required<number | string>();
  readonly label = input.required<string>();
  readonly tone = input<'purple' | 'yellow'>('purple');
}
