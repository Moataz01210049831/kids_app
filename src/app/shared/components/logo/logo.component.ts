import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { APP_BRAND } from '../../../core/constants/app-brand';

/**
 * Brand logo.
 * - size "lg" / "sm": default title size (a page can also set `font-size` on <app-logo> to scale everything).
 * - layout "stacked": palette above the title (start, child profile); "inline": palette beside it (sign-up).
 * CSS hooks: --logo-icon-width, --logo-tagline-size.
 */
@Component({
  selector: 'app-logo',
  templateUrl: './logo.component.html',
  styleUrl: './logo.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.logo--lg]': 'size() === "lg"',
    '[class.logo--sm]': 'size() === "sm"',
    '[class.logo--inline]': 'layout() === "inline"',
  },
})
export class LogoComponent {
  readonly size = input<'sm' | 'lg'>('lg');
  readonly layout = input<'stacked' | 'inline'>('stacked');
  readonly showTagline = input(false);

  protected readonly brand = APP_BRAND;
}
