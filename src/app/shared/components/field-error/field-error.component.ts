import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** The parts of a Signal Forms FieldState this component reads. */
export interface FieldErrorSource {
  touched(): boolean;
  errors(): readonly { message?: string }[];
}

/**
 * Shows the first validation message of a Signal Forms field once the user has touched it.
 * Usage: <app-field-error [state]="form.email()" />
 */
@Component({
  selector: 'app-field-error',
  template: `
    @if (message(); as text) {
      <p class="field-error" role="alert">{{ text }}</p>
    }
  `,
  styles: `
    .field-error {
      margin: 6px 14px 0;
      color: var(--ion-color-danger);
      font-size: 13px;
      font-weight: 600;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FieldErrorComponent {
  readonly state = input.required<FieldErrorSource>();

  protected readonly message = computed(() => {
    const state = this.state();
    return state.touched() ? (state.errors()[0]?.message ?? null) : null;
  });
}
