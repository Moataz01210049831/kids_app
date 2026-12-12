import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { BackButtonComponent } from '../back-button/back-button.component';

/** Inner-screen header without the logo: back button, title, optional subtitle. */
@Component({
  selector: 'app-page-header',
  imports: [BackButtonComponent],
  template: `
    <div class="head">
      @if (backHref()) {
        <app-back-button class="head__back" boxed [defaultHref]="backHref()!" />
      }
      <h1 class="head__title">{{ title() }}</h1>
    </div>
    @if (subtitle()) {
      <p class="subtitle">{{ subtitle() }}</p>
    }
  `,
  styleUrl: './page-header.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageHeaderComponent {
  readonly title = input.required<string>();
  readonly subtitle = input<string>();
  /** Where back goes when there is no history; no back button when empty. */
  readonly backHref = input<string>();
}
