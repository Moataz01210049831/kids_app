import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AlertController, IonContent, IonIcon, NavController } from '@ionic/angular';

import { APP_ROUTES } from '../../core/constants/app-brand';
import { ageGroupById, avatarById } from '../../core/constants/catalog';
import type { ChildProfile } from '../../core/models';
import { ChildrenStore } from '../../core/state/children.store';
import { ParentAccessStore } from '../../core/state/parent-access.store';
import { SessionStore } from '../../core/state/session.store';
import { LogoComponent, ParentModeService, RaysComponent } from '../../shared';

interface ProfileCard {
  id: string;
  name: string;
  age: string;
  avatarSrc: string;
  tint: string;
}

@Component({
  selector: 'app-profiles',
  imports: [IonContent, IonIcon, LogoComponent, RaysComponent],
  templateUrl: './profiles.page.html',
  styleUrl: './profiles.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfilesPage {
  private readonly nav = inject(NavController);
  private readonly session = inject(SessionStore);
  private readonly alerts = inject(AlertController);
  private readonly children = inject(ChildrenStore);
  private readonly parentMode = inject(ParentModeService);
  private readonly parentAccess = inject(ParentAccessStore);

  /** Children shaped for the cards; recomputed whenever the store's signal changes. */
  protected readonly cards = computed<ProfileCard[]>(() =>
    this.children.children().map((child: ChildProfile) => {
      const avatar = avatarById(child.avatarId);
      return {
        id: child.id,
        name: child.nickname,
        age: ageGroupById(child.ageGroup).short,
        avatarSrc: avatar.src,
        tint: avatar.tint,
      };
    }),
  );

  protected openChild(card: ProfileCard): void {
    this.children.select(card.id);
    // New root: back from the child area must not return to sign-in screens.
    this.nav.navigateRoot(APP_ROUTES.kidHome);
  }

  protected addChild(): void {
    this.nav.navigateForward(APP_ROUTES.newChild);
  }

  /** Parent dashboard, protected by the parent PIN (the lock badge). */
  protected openParentDashboard(): void {
    void this.parentMode.enter();
  }

  /** Asks first, then clears the session and starts over at the sign-in screen. */
  protected async signOut(): Promise<void> {
    const alert = await this.alerts.create({
      header: 'تسجيل الخروج',
      message: 'هل تريد تسجيل الخروج من حساب ولي الأمر؟',
      buttons: [
        { text: 'إلغاء', role: 'cancel' },
        {
          text: 'تسجيل الخروج',
          role: 'destructive',
          handler: () => {
            this.children.clearActive();
            this.parentAccess.reset();
            this.session.signOut();
            this.nav.navigateRoot(APP_ROUTES.login);
          },
        },
      ],
    });
    await alert.present();
  }
}
