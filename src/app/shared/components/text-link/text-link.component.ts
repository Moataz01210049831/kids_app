import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * "لديك حساب بالفعل؟ تسجيل الدخول" line, used on the start and sign-up screens.
 * `outlined` draws it inside a pill, as on the start screen.
 */
@Component({
  selector: 'app-text-link',
  imports: [RouterLink],
  template: `
    <p class="text-link">
      {{ prompt() }}
      <a [routerLink]="link()">{{ label() }}</a>
    </p>
  `,
  styles: `
    :host {
      display: block;
    }
    .text-link {
      margin: 0;
      text-align: center;
      font-size: 15px;
      color: var(--app-text-muted);
    }
    a {
      color: var(--ion-color-primary);
      font-weight: 700;
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    :host(.outlined) .text-link {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-height: 50px;
      padding: 0 20px;
      border: 1.5px solid #cfc6ec;
      border-radius: var(--app-radius-pill);
      background: rgba(255, 255, 255, 0.65);
      color: var(--app-ink);
      font-size: 16px;
      font-weight: 600;
    }
    :host(.outlined) a {
      color: var(--app-brand-purple);
      font-weight: 800;
      text-decoration: none;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.outlined]': 'variant() === "outlined"' },
})
export class TextLinkComponent {
  readonly prompt = input('');
  readonly label = input.required<string>();
  readonly link = input.required<string | unknown[]>();
  readonly variant = input<'plain' | 'outlined'>('plain');
}
