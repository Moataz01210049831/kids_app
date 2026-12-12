import { Injectable, inject, signal } from '@angular/core';
import { AlertController, ModalController, ToastController } from '@ionic/angular';

import type { Artwork } from '../../core/models';
import { ParentReviewService } from '../../core/services/parent-review.service';
import { ImageViewerComponent } from '../components/image-viewer/image-viewer.component';
import { RejectDialogComponent } from '../dialogs/reject-dialog.component';

/**
 * UI flow around a parent's review: preview, confirm, ask for a reason, report the result.
 * The rules themselves live in ParentReviewService.
 */
@Injectable({ providedIn: 'root' })
export class ReviewActionsService {
  private readonly review = inject(ParentReviewService);
  private readonly alerts = inject(AlertController);
  private readonly modals = inject(ModalController);
  private readonly toasts = inject(ToastController);

  /** Artwork whose decision is being sent (disables its buttons). */
  readonly busyId = signal<string | null>(null);

  async preview(artwork: Artwork): Promise<void> {
    const modal = await this.modals.create({
      component: ImageViewerComponent,
      componentProps: {
        src: artwork.imageUrl,
        alt: artwork.title,
        caption: `${artwork.title} • ${artwork.artist.name}`,
      },
    });
    await modal.present();
  }

  async approve(artwork: Artwork): Promise<void> {
    const alert = await this.alerts.create({
      header: 'الموافقة على الرسمة',
      message: `ستُنشر «${artwork.title}» بعد اجتياز مراجعة المحتوى في المنصة، وسيصل إشعار إلى ${artwork.artist.name}.`,
      buttons: [
        { text: 'إلغاء', role: 'cancel' },
        { text: 'موافقة', role: 'confirm' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'confirm') return;

    await this.run(artwork, () => this.review.approve(artwork.id), `تمت الموافقة على «${artwork.title}» ✅`);
  }

  async reject(artwork: Artwork): Promise<void> {
    const modal = await this.modals.create({
      component: RejectDialogComponent,
      componentProps: { artworkTitle: artwork.title, childName: artwork.artist.name },
      cssClass: 'app-dialog',
    });
    await modal.present();
    const { data, role } = await modal.onDidDismiss<{ reason: string } | null>();
    if (role !== 'confirm' || !data?.reason) return;

    await this.run(
      artwork,
      () => this.review.reject(artwork.id, data.reason),
      `تم رفض «${artwork.title}» وإبلاغ ${artwork.artist.name}`,
    );
  }

  private async run(artwork: Artwork, action: () => Promise<unknown>, success: string): Promise<void> {
    this.busyId.set(artwork.id);
    try {
      await action();
      await this.toast(success, 'success');
    } catch {
      await this.toast('تعذّر حفظ القرار، حاول مرة أخرى.', 'danger');
    } finally {
      this.busyId.set(null);
    }
  }

  private async toast(message: string, color: 'success' | 'danger'): Promise<void> {
    const toast = await this.toasts.create({ message, color, duration: 2500, position: 'top' });
    await toast.present();
  }
}
