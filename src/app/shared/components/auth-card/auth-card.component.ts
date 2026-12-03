import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { RaysComponent } from '../rays/rays.component';

/**
 * Rounded card used by the auth screens (sign-up, login, ...):
 * title between yellow rays, optional subtitle, then the projected form.
 * CSS hook: --auth-card-title-size. Sizes use cqw, so place it inside a `container-type: inline-size` page.
 */
@Component({
  selector: 'app-auth-card',
  imports: [RaysComponent],
  template: `
    <div class="heading">
      <app-rays side="right" />
      <h1 class="title">{{ heading() }}</h1>
      <app-rays side="left" />
    </div>
    @if (subtitle()) {
      <p class="subtitle">{{ subtitle() }}</p>
    }
    <ng-content />
  `,
  styles: `
    :host {
      position: relative;
      z-index: 2;
      display: block;
      padding: 4cqw 6cqw 6cqw;
      border: 1px solid rgba(255, 255, 255, 0.9);
      border-radius: 7cqw 7cqw 5cqw 5cqw;
      background: linear-gradient(180deg, #f2eafe 0%, #f9f6fe 22%, #faf7fe 60%, #f8f4fe 100%);
      box-shadow: 0 -2px 24px rgba(106, 34, 194, 0.08);
    }
    .heading {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 2.4cqw;
    }
    app-rays {
      font-size: 7cqw;
    }
    .title {
      margin: 0;
      font-family: var(--app-font-display);
      font-size: var(--auth-card-title-size, 7cqw);
      font-weight: 800;
      line-height: 1.3;
      color: #3b1a8c;
      white-space: nowrap;
    }
    .subtitle {
      margin: 1cqw auto 0;
      max-width: 62cqw;
      text-align: center;
      font-size: 4.2cqw;
      font-weight: 500;
      line-height: 1.45;
      color: #4f4870;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthCardComponent {
  readonly heading = input.required<string>();
  readonly subtitle = input<string>();
}
