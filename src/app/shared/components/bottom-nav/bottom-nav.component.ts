import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { IonIcon } from '@ionic/angular';

import type { NavItem } from '../../../core/constants/navigation';
import { KID_NAV } from '../../../core/constants/navigation';

/** Floating bottom navigation with the raised "add" button in the middle. */
@Component({
  selector: 'app-bottom-nav',
  imports: [RouterLink, RouterLinkActive, IonIcon],
  template: `
    <nav class="nav" aria-label="التنقل الرئيسي">
      @for (item of items(); track item.link) {
        <a
          class="nav__item"
          [class.nav__item--primary]="item.primary"
          [routerLink]="item.link"
          routerLinkActive="nav__item--active"
          ariaCurrentWhenActive="page"
        >
          <span class="nav__icon" aria-hidden="true"><ion-icon [name]="item.icon" /></span>
          <span class="nav__label">{{ item.label }}</span>
        </a>
      }
    </nav>
  `,
  styleUrl: './bottom-nav.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BottomNavComponent {
  readonly items = input<readonly NavItem[]>(KID_NAV);
}
