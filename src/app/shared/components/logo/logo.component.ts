import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { APP_BRAND } from '../../../core/constants/app-brand';

/** Brand logo: the start screen uses size "lg" with tagline, the home header uses "sm". */
@Component({
  selector: 'app-logo',
  templateUrl: './logo.component.html',
  styleUrl: './logo.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': '"logo--" + size()' },
})
export class LogoComponent {
  readonly size = input<'sm' | 'lg'>('lg');
  readonly showTagline = input(false);

  protected readonly brand = APP_BRAND;
}
