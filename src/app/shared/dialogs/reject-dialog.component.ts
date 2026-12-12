import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { IonIcon, ModalController } from '@ionic/angular';

import { ButtonComponent } from '../components/button/button.component';

export const REASON_MAX_LENGTH = 150;

/** Kind, ready-made reasons the child will read. */
const QUICK_REASONS = ['الصورة غير واضحة، جرّب تصويرها مرة أخرى', 'تحتوي على معلومات شخصية', 'غير مناسبة للنشر'];

/** Asks the parent why the artwork is rejected. Dismisses with `{ reason }` and role "confirm". */
@Component({
  selector: 'app-reject-dialog',
  imports: [ReactiveFormsModule, MatFormField, MatLabel, MatInput, IonIcon, ButtonComponent],
  templateUrl: './reject-dialog.component.html',
  styleUrl: './dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RejectDialogComponent {
  // Modal props: Ionic assigns componentProps directly (not via setInput), so these are plain fields.
  artworkTitle = '';
  childName = '';

  private readonly modalCtrl = inject(ModalController);

  protected readonly maxLength = REASON_MAX_LENGTH;
  protected readonly quickReasons = QUICK_REASONS;
  protected readonly reason = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.minLength(3), Validators.maxLength(REASON_MAX_LENGTH)],
  });

  protected pick(text: string): void {
    this.reason.setValue(text);
    this.reason.markAsTouched();
  }

  protected submit(): void {
    this.reason.markAsTouched();
    if (this.reason.invalid) return;
    void this.modalCtrl.dismiss({ reason: this.reason.value.trim() }, 'confirm');
  }

  protected cancel(): void {
    void this.modalCtrl.dismiss(null, 'cancel');
  }
}
