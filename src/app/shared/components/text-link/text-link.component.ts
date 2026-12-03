import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** "لديك حساب بالفعل؟ تسجيل الدخول" footer line, used on the start and sign-up screens. */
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
    .text-link {
      margin: 0;
      text-align: center;
      font-size: 14px;
      color: var(--app-text-muted);
    }
    a {
      color: var(--ion-color-primary);
      font-weight: 700;
      text-decoration: underline;
      text-underline-offset: 3px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TextLinkComponent {
  readonly prompt = input('');
  readonly label = input.required<string>();
  readonly link = input.required<string | unknown[]>();
}
