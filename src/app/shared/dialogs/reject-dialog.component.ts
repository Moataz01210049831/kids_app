import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { IonIcon, ModalController } from '@ionic/angular';

import { REJECTION_REASONS } from '../../core/constants/catalog';
import type { RejectionReasonId } from '../../core/models';
import { ButtonComponent } from '../components/button/button.component';

/**
 * Asks the parent why the artwork is not shared. Predefined reasons only: the child reads a kind,
 * ready-made explanation (no free text). Dismisses with `{ reason }` and role "confirm".
 */
@Component({
  selector: 'app-reject-dialog',
  imports: [IonIcon, ButtonComponent],
  templateUrl: './reject-dialog.component.html',
  styleUrl: './dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RejectDialogComponent {
  // Modal props: Ionic assigns componentProps directly (not via setInput), so these are plain fields.
  artworkTitle = '';
  childName = '';

  private readonly modalCtrl = inject(ModalController);

  protected readonly reasons = REJECTION_REASONS;
  protected readonly reason = signal<RejectionReasonId | null>(null);
  protected readonly touched = signal(false);

  protected forChild(): string | null {
    const id = this.reason();
    return id ? (this.reasons.find((r) => r.id === id)?.forChild ?? null) : null;
  }

  protected submit(): void {
    this.touched.set(true);
    const reason = this.reason();
    if (!reason) return;
    void this.modalCtrl.dismiss({ reason }, 'confirm');
  }

  protected cancel(): void {
    void this.modalCtrl.dismiss(null, 'cancel');
  }
}
