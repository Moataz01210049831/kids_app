import { ChangeDetectionStrategy, Component, booleanAttribute, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';

import { APP_ROUTES } from '../../../core/constants/app-brand';
import { avatarById } from '../../../core/constants/catalog';
import { ChildrenStore } from '../../../core/state/children.store';
import { BackButtonComponent } from '../back-button/back-button.component';
import { LogoComponent } from '../logo/logo.component';
import { RaysComponent } from '../rays/rays.component';

/**
 * Header of the child area: [start] logo [end].
 * - start "avatar": the active child's avatar; tapping it switches child ("من يشاهد الآن؟").
 * - start "back": back arrow (inner screens).
 * - bell: notifications button with an unread dot.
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
export class TopBarComponent {
  readonly start = input<'avatar' | 'back' | 'none'>('avatar');
  readonly backHref = input<string>(APP_ROUTES.kidHome);
  readonly showBell = input(true, { transform: booleanAttribute });
  readonly hasNotifications = input(false, { transform: booleanAttribute });
  readonly showTagline = input(false, { transform: booleanAttribute });
  readonly rays = input(false, { transform: booleanAttribute });
  readonly bellPressed = output<void>();

  private readonly children = inject(ChildrenStore);

  protected readonly switchLink = APP_ROUTES.home;
  protected readonly child = computed(() => {
    const child = this.children.activeChild();
    return child ? { name: child.nickname, avatar: avatarById(child.avatarId) } : null;
  });
}
