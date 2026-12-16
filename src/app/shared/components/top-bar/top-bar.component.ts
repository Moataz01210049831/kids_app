import type { OnInit } from '@angular/core';
import { ChangeDetectionStrategy, Component, booleanAttribute, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon, ModalController } from '@ionic/angular';

import { APP_ROUTES } from '../../../core/constants/app-brand';
import { avatarById } from '../../../core/constants/catalog';
import { ChildrenStore } from '../../../core/state/children.store';
import { NotificationsStore } from '../../../core/state/notifications.store';
import { BackButtonComponent } from '../back-button/back-button.component';
import { ChildNotificationsComponent } from '../child-notifications/child-notifications.component';
import { LogoComponent } from '../logo/logo.component';
import { RaysComponent } from '../rays/rays.component';

/**
 * Header of the child area: [start] logo [end].
 * - start "avatar": the active child's avatar; tapping it switches child ("من يشاهد الآن؟").
 * - start "back": back arrow (inner screens).
 * - start "parent": parent icon (parent area), links to the parent settings.
 * - bell "child": the active child's notifications (dot when unread).
 *   bell "custom": the page sets hasNotifications and handles bellPressed.
 * Anything projected (page title, subtitle) renders under the row.
 * CSS hook: --top-bar-logo-size (logo title size).
 */
@Component({
  selector: 'app-top-bar',
  imports: [RouterLink, IonIcon, BackButtonComponent, LogoComponent, RaysComponent],
  templateUrl: './top-bar.component.html',
  styleUrl: './top-bar.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TopBarComponent implements OnInit {
  readonly start = input<'avatar' | 'back' | 'parent' | 'none'>('avatar');
  readonly backHref = input<string>(APP_ROUTES.kidHome);
  readonly showBell = input(true, { transform: booleanAttribute });
  readonly hasNotifications = input(false, { transform: booleanAttribute });
  readonly showTagline = input(false, { transform: booleanAttribute });
  readonly rays = input(false, { transform: booleanAttribute });
  readonly bell = input<'child' | 'custom'>('child');
  readonly bellPressed = output<void>();

  private readonly children = inject(ChildrenStore);
  private readonly notifications = inject(NotificationsStore);
  private readonly modals = inject(ModalController);

  protected readonly switchLink = APP_ROUTES.home;
  protected readonly parentSettingsLink = APP_ROUTES.parentSettings;
  protected readonly showDot = computed(() =>
    this.bell() === 'child' ? this.notifications.unreadCount() > 0 : this.hasNotifications(),
  );
  protected readonly child = computed(() => {
    const child = this.children.activeChild();
    return child ? { name: child.nickname, avatar: avatarById(child.avatarId) } : null;
  });

  ngOnInit(): void {
    // The child's messages come from their own gallery: load it once if no screen has yet.
    if (this.bell() === 'child' && this.showBell()) void this.notifications.refresh();
  }

  protected async onBell(): Promise<void> {
    if (this.bell() === 'custom') {
      this.bellPressed.emit();
      return;
    }
    const modal = await this.modals.create({
      component: ChildNotificationsComponent,
      breakpoints: [0, 0.6, 0.95],
      initialBreakpoint: 0.6,
    });
    await modal.present();
    await modal.onDidDismiss();
    this.notifications.markActiveChildRead();
  }
}
