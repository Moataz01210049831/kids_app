import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { IonRouterOutlet } from '@ionic/angular';
import { filter } from 'rxjs';

import type { NavItem } from '../../core/constants/navigation';
import { activeNavIndex, KID_NAV } from '../../core/constants/navigation';
import type { PageDirection } from '../animations/page-transition';
import { pageTransition } from '../animations/page-transition';
import { BottomNavComponent } from '../components/bottom-nav/bottom-nav.component';

/**
 * Area layout: screens stack in their own outlet above a bottom navigation.
 * The items come from the route's `data.navItems` (child area by default).
 */
@Component({
  selector: 'app-nav-shell',
  imports: [IonRouterOutlet, BottomNavComponent],
  template: `
    <ion-router-outlet class="shell__outlet" [animation]="transition" />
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
    /* The on-screen keyboard needs the room; the bar comes back when it closes. */
    :host(.shell--keyboard) .shell__nav {
      display: none;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.shell--raised]': 'hasRaisedItem()',
    '[class.shell--keyboard]': 'keyboardOpen()',
    '(window:ionKeyboardDidShow)': 'keyboardOpen.set(true)',
    '(window:ionKeyboardDidHide)': 'keyboardOpen.set(false)',
  },
})
export class NavShellComponent {
  /** Bound from route data (withComponentInputBinding). */
  readonly navItems = input<readonly NavItem[]>(KID_NAV);

  /** The raised "add" button rises above the bar; global.scss adds room for it at the end of each page. */
  protected readonly hasRaisedItem = computed(() => this.navItems().some((item) => item.primary));
  protected readonly keyboardOpen = signal(false);

  /**
   * Direction of the next page transition. Between two tabs it follows the bar order (a tab further along the
   * reading direction is "forward"); otherwise Ionic's own guess (push = forward, back button = back) is kept.
   */
  private tabDirection: PageDirection | null = null;
  protected readonly transition = pageTransition((ionicDirection) => this.tabDirection ?? ionicDirection);

  constructor() {
    const router = inject(Router);
    router.events
      .pipe(
        filter((event): event is NavigationStart => event instanceof NavigationStart),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        const items = this.navItems();
        const from = activeNavIndex(items, router.url);
        const to = activeNavIndex(items, event.url);
        const betweenTabs = from >= 0 && to >= 0 && from !== to && this.isTabRoot(items[to], event.url);
        this.tabDirection = betweenTabs ? (to > from ? 'forward' : 'back') : null;
      });
  }

  /** Only a tab's own page counts as a tab switch (opening an artwork under Explore is a normal push). */
  private isTabRoot(item: NavItem, url: string): boolean {
    return url.split(/[?#]/)[0].replace(/\/+$/, '') === item.link;
  }
}
