import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IonRouterOutlet } from '@ionic/angular';

import type { NavItem } from '../../core/constants/navigation';
import { KID_NAV } from '../../core/constants/navigation';
import { BottomNavComponent } from '../components/bottom-nav/bottom-nav.component';

/**
 * Area layout: screens stack in their own outlet above a bottom navigation.
 * The items come from the route's `data.navItems` (child area by default).
 */
@Component({
  selector: 'app-nav-shell',
  imports: [IonRouterOutlet, BottomNavComponent],
  template: `
    <ion-router-outlet class="shell__outlet" />
    <app-bottom-nav class="shell__nav" [items]="navItems()" />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      background: #f8f5fd;
    }
    .shell__outlet {
      position: relative;
      flex: 1;
    }
    .shell__nav {
      position: relative;
      z-index: 10;
      margin-top: -16px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NavShellComponent {
  /** Bound from route data (withComponentInputBinding). */
  readonly navItems = input<readonly NavItem[]>(KID_NAV);
}
