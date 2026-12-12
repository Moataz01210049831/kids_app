import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatFormField, MatLabel, MatPrefix, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { IonIcon, ModalController } from '@ionic/angular';

import { authErrorMessage } from '../../core/auth/auth-error-messages';
import { AuthError } from '../../core/repositories/auth.repository';
import { DEVICE_SESSION } from '../../core/repositories/device-session';
import { ButtonComponent } from '../components/button/button.component';

export type ParentPasswordPurpose = 'unlock' | 'exit-child';

/**
 * Asks for the parent's account password and has the server verify it: either unlocks the parent area
 * after inactivity, or leaves child mode. The password is sent once and never stored.
 * Dismisses with role "confirm" once the server accepted it.
 */
@Component({
  selector: 'app-parent-password-dialog',
  imports: [ReactiveFormsModule, MatFormField, MatLabel, MatInput, MatPrefix, MatSuffix, IonIcon, ButtonComponent],
  templateUrl: './parent-password-dialog.component.html',
  styleUrl: './dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ParentPasswordDialogComponent {
  // Modal prop: Ionic assigns componentProps directly (not via setInput), so this is a plain field.
  purpose: ParentPasswordPurpose = 'unlock';

  private readonly modalCtrl = inject(ModalController);
  private readonly session = inject(DEVICE_SESSION);

  protected readonly password = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(128)],
  });
  protected readonly form = new FormGroup({ password: this.password });
  protected readonly showPassword = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected async submit(): Promise<void> {
    this.password.markAsTouched();
    if (this.password.invalid || this.busy()) return;

    this.busy.set(true);
    this.error.set(null);
    try {
      const password = this.password.value;
      if (this.purpose === 'exit-child') await this.session.exitChild(password);
      else await this.session.unlockParent(password);
      await this.modalCtrl.dismiss(true, 'confirm');
    } catch (error) {
      if (error instanceof AuthError && error.code === 'session-expired') {
        // The server ended the session: the app signs out (handled by the caller's navigation).
        await this.modalCtrl.dismiss(false, 'signed-out');
        return;
      }
      this.error.set(
        error instanceof AuthError && error.code === 'invalid-credentials'
          ? 'كلمة المرور غير صحيحة'
          : authErrorMessage(error),
      );
      this.password.reset();
    } finally {
      this.busy.set(false);
    }
  }

  protected cancel(): void {
    void this.modalCtrl.dismiss(false, 'cancel');
  }
}
