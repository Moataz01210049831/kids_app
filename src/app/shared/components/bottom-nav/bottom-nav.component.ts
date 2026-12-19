import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { filter, map } from 'rxjs';

import type { NavItem } from '../../../core/constants/navigation';
import { activeNavIndex, KID_NAV } from '../../../core/constants/navigation';

/**
 * Floating bottom navigation: one white bar, the primary ("add") item raised in a curved bump,
 * and a lavender indicator that slides to the active tab. The active tab comes from the router URL.
 */
@Component({
  selector: 'app-bottom-nav',
  imports: [RouterLink, IonIcon],
  template: `
    <nav class="nav" aria-label="التنقل الرئيسي" [style.--count]="items().length">
      <span
        class="nav__indicator"
        [class.nav__indicator--hidden]="!indicatorVisible()"
        [style.--index]="indicatorIndex()"
        aria-hidden="true"
      ></span>

      @for (item of items(); track item.link; let i = $index) {
        @if (item.primary) {
          <a
            class="nav__item nav__item--create"
            [class.nav__item--active]="i === activeIndex()"
            [class.nav__item--burst-a]="burst() % 2 === 1"
            [class.nav__item--burst-b]="burst() > 0 && burst() % 2 === 0"
            [routerLink]="item.link"
            [attr.aria-current]="i === activeIndex() ? 'page' : null"
            (click)="celebrate()"
          >
            <span class="nav__bump" aria-hidden="true"></span>
            <span class="nav__create-btn" aria-hidden="true">
              <ion-icon [name]="item.icon" />
              <span class="nav__spark nav__spark--1"></span>
              <span class="nav__spark nav__spark--2"></span>
              <span class="nav__spark nav__spark--3"></span>
            </span>
            <span class="nav__label">{{ item.label }}</span>
          </a>
        } @else {
          <a
            class="nav__item"
            [class.nav__item--active]="i === activeIndex()"
            [routerLink]="item.link"
            [attr.aria-current]="i === activeIndex() ? 'page' : null"
          >
            <span class="nav__icon" aria-hidden="true"><ion-icon [name]="item.icon" /></span>
            <span class="nav__label">{{ item.label }}</span>
          </a>
        }
      }
    </nav>
  `,
  styleUrl: './bottom-nav.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BottomNavComponent {
  readonly items = input<readonly NavItem[]>(KID_NAV);

  private readonly router = inject(Router);
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  protected readonly activeIndex = computed(() => activeNavIndex(this.items(), this.url()));

  /** The indicator sits behind normal tabs only: the raised button has its own active look. */
  protected readonly indicatorVisible = computed(() => {
    const index = this.activeIndex();
    return index >= 0 && !this.items()[index].primary;
  });

  /** While hidden it stays where it was, so it slides from there when it comes back. */
  protected readonly indicatorIndex = linkedSignal<number, number>({
    source: this.activeIndex,
    computation: (index, previous) => (this.indicatorVisible() ? index : (previous?.value ?? 0)),
  });

  /** Counts presses; the two alternating classes restart the short sparkle animation on every press. */
  protected readonly burst = signal(0);

  protected celebrate(): void {
    this.burst.update((count) => count + 1);
  }
}
