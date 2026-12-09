import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonIcon, ToastController } from '@ionic/angular';

import { APP_ROUTES } from '../../core/constants/app-brand';
import { ageGroupById, avatarById } from '../../core/constants/catalog';
import type { ChildProfile } from '../../core/models';
import { ChildrenStore } from '../../core/state/children.store';
import { LogoComponent, RaysComponent } from '../../shared';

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
  private readonly router = inject(Router);
  private readonly children = inject(ChildrenStore);
  private readonly toasts = inject(ToastController);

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

  protected async openChild(card: ProfileCard): Promise<void> {
    this.children.select(card.id);
    // TODO: navigate to the child's home once that screen is designed.
    await this.notify(`أهلاً ${card.name}! شاشة الطفل ستتوفر قريباً`);
  }

  protected addChild(): void {
    this.router.navigateByUrl(APP_ROUTES.newChild);
  }

  /** TODO: parent dashboard, protected by the parent's password/PIN (the lock badge). */
  protected async openParentDashboard(): Promise<void> {
    await this.notify('لوحة ولي الأمر ستتوفر قريباً');
  }

  private async notify(message: string): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 2500, position: 'top', color: 'primary' });
    await toast.present();
  }
}
