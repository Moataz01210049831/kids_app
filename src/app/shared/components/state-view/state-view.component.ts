import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { IonIcon, IonSpinner } from '@ionic/angular';

import { ButtonComponent } from '../button/button.component';

export type StateViewKind = 'loading' | 'empty' | 'error';

const DEFAULTS: Record<StateViewKind, { icon: string; title: string }> = {
  loading: { icon: '', title: 'جاري التحميل...' },
  empty: { icon: 'images-outline', title: 'لا يوجد شيء هنا بعد' },
  error: { icon: 'cloud-offline-outline', title: 'حدث خطأ ما' },
};

/** Loading, empty and error placeholders for lists and screens. */
@Component({
  selector: 'app-state-view',
  imports: [IonIcon, IonSpinner, ButtonComponent],
  template: `
    @if (kind() === 'loading') {
      <ion-spinner name="crescent" color="primary" aria-hidden="true" />
    } @else {
      <span class="state__icon" [class.state__icon--error]="kind() === 'error'" aria-hidden="true">
        <ion-icon [name]="resolvedIcon()" />
      </span>
    }
    <p class="state__title">{{ resolvedTitle() }}</p>
    @if (message()) {
      <p class="state__message">{{ message() }}</p>
    }
    @if (actionLabel()) {
      <app-button
        class="state__action"
        [block]="false"
        variant="outline"
        [icon]="kind() === 'error' ? 'refresh' : undefined"
        (pressed)="action.emit()"
      >
        {{ actionLabel() }}
      </app-button>
    }
  `,
  styleUrl: './state-view.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.role]': 'kind() === "error" ? "alert" : "status"',
    '[attr.aria-busy]': 'kind() === "loading"',
  },
})
export class StateViewComponent {
  readonly kind = input.required<StateViewKind>();
  readonly title = input<string>();
  readonly message = input<string>();
  readonly icon = input<string>();
  readonly actionLabel = input<string>();
  readonly action = output<void>();

  protected readonly resolvedIcon = computed(() => this.icon() ?? DEFAULTS[this.kind()].icon);
  protected readonly resolvedTitle = computed(() => this.title() ?? DEFAULTS[this.kind()].title);
}
