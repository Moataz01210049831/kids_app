import { Injectable, inject } from '@angular/core';
import { ModalController, NavController } from '@ionic/angular';

import { APP_ROUTES } from '../../core/constants/app-brand';
import { ParentAccessStore } from '../../core/state/parent-access.store';
import { ParentPinDialogComponent } from '../dialogs/parent-pin-dialog.component';

/** Switching between child mode and the PIN-protected parent area. */
@Injectable({ providedIn: 'root' })
export class ParentModeService {
  private readonly access = inject(ParentAccessStore);
  private readonly modals = inject(ModalController);
  private readonly nav = inject(NavController);

  /** Asks for the PIN (or to create one), then opens the parent dashboard. */
  async enter(): Promise<void> {
    if (!this.access.isUnlockedNow()) {
      const modal = await this.modals.create({
        component: ParentPinDialogComponent,
        componentProps: { pinMode: this.access.hasPin() ? 'verify' : 'create' },
        cssClass: 'app-dialog',
      });
      await modal.present();
      const { role } = await modal.onDidDismiss();
      if (role !== 'confirm') return;
    }
    await this.nav.navigateRoot(APP_ROUTES.parentDashboard);
  }

  /** Locks parent mode and goes back to choosing a child. */
  async exit(): Promise<void> {
    this.access.lock();
    await this.nav.navigateRoot(APP_ROUTES.home, { animationDirection: 'back' });
  }
}
