import { Injectable, inject } from '@angular/core';
import { ModalController, NavController } from '@ionic/angular';

import { APP_ROUTES } from '../../core/constants/app-brand';
import { DEVICE_SESSION } from '../../core/repositories/device-session';
import { SessionStore } from '../../core/state/session.store';
import { ParentPasswordDialogComponent, type ParentPasswordPurpose } from '../dialogs/parent-password-dialog.component';

/**
 * Switching between child mode and the parent area. Unlocking always goes through the server
 * (password reauthentication); the app never decides on its own that the parent area is open.
 */
@Injectable({ providedIn: 'root' })
export class ParentModeService {
  private readonly session = inject(SessionStore);
  private readonly device = inject(DEVICE_SESSION);
  private readonly modals = inject(ModalController);
  private readonly nav = inject(NavController);
  private asking: Promise<boolean> | null = null;

  /** Opens the parent dashboard, asking for the password first when needed. */
  async enter(): Promise<void> {
    if (await this.ensureUnlocked()) await this.nav.navigateRoot(APP_ROUTES.parentDashboard);
  }

  /**
   * True once the device is in parent mode with the parent area unlocked: asks for the password
   * (leaving child mode, or unlocking after inactivity) when it isn't. One prompt at a time.
   */
  ensureUnlocked(): Promise<boolean> {
    if (this.session.isParentUnlocked()) return Promise.resolve(true);
    this.asking ??= this.ask(this.session.isChildMode() ? 'exit-child' : 'unlock').finally(() => (this.asking = null));
    return this.asking;
  }

  /** Locks the parent area (on the server too) and goes back to choosing a child. */
  async exit(): Promise<void> {
    await this.device.lockParent();
    await this.nav.navigateRoot(APP_ROUTES.home, { animationDirection: 'back' });
  }

  private async ask(purpose: ParentPasswordPurpose): Promise<boolean> {
    const modal = await this.modals.create({
      component: ParentPasswordDialogComponent,
      componentProps: { purpose },
      cssClass: 'app-dialog',
    });
    await modal.present();
    const { role } = await modal.onDidDismiss();
    if (role === 'signed-out') {
      await this.nav.navigateRoot(APP_ROUTES.login);
      return false;
    }
    return role === 'confirm' && this.session.isParentUnlocked();
  }
}
