import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import type { AbstractControl, ValidationErrors } from '@angular/forms';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatFormField, MatLabel, MatPrefix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { IonIcon, ModalController } from '@ionic/angular';

import { PIN_LENGTH, ParentAccessStore, isValidPin } from '../../core/state/parent-access.store';
import { ButtonComponent } from '../components/button/button.component';

const pinValidators = [
  Validators.required,
  (c: AbstractControl): ValidationErrors | null => (isValidPin(String(c.value ?? '')) ? null : { pin: true }),
];

function pinsMatch(group: AbstractControl): ValidationErrors | null {
  const { pin, confirm } = (
    group as FormGroup<{ pin: FormControl<string>; confirm: FormControl<string> }>
  ).getRawValue();
  return confirm && pin !== confirm ? { mismatch: true } : null;
}

/**
 * Parent-mode PIN: creates one the first time, verifies it afterwards.
 * Dismisses with role "confirm" once parent mode is unlocked.
 */
@Component({
  selector: 'app-parent-pin-dialog',
  imports: [ReactiveFormsModule, MatFormField, MatLabel, MatInput, MatPrefix, IonIcon, ButtonComponent],
  templateUrl: './parent-pin-dialog.component.html',
  styleUrl: './dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ParentPinDialogComponent {
  // Modal props: Ionic assigns componentProps directly (not via setInput), so these are plain fields.
  pinMode: 'create' | 'verify' = 'verify';

  private readonly modalCtrl = inject(ModalController);
  private readonly access = inject(ParentAccessStore);

  protected readonly pinLength = PIN_LENGTH;
  protected readonly form = new FormGroup(
    {
      pin: new FormControl('', { nonNullable: true, validators: pinValidators }),
      confirm: new FormControl('', { nonNullable: true }),
    },
    { validators: pinsMatch },
  );
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected async submit(): Promise<void> {
    if (this.pinMode === 'create') {
      this.form.controls.confirm.addValidators(pinValidators);
      this.form.controls.confirm.updateValueAndValidity();
    }
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;

    this.busy.set(true);
    this.error.set(null);
    try {
      const { pin } = this.form.getRawValue();
      if (this.pinMode === 'create') {
        await this.access.createPin(pin);
        await this.modalCtrl.dismiss(true, 'confirm');
        return;
      }
      const result = await this.access.verify(pin);
      if (result.ok) {
        await this.modalCtrl.dismiss(true, 'confirm');
      } else if (result.reason === 'locked') {
        this.error.set(`محاولات كثيرة. حاول مرة أخرى بعد ${result.retryInSeconds} ثانية.`);
      } else {
        this.error.set(`الرمز غير صحيح. تبقّى ${result.attemptsLeft} محاولات.`);
      }
      this.form.controls.pin.reset();
    } finally {
      this.busy.set(false);
    }
  }

  protected cancel(): void {
    void this.modalCtrl.dismiss(false, 'cancel');
  }
}
