import { Injectable, inject, signal } from '@angular/core';
import { AlertController, ModalController, ToastController } from '@ionic/angular';

import { artworkErrorMessage } from '../../core/artworks/artwork-error-messages';
import { ArtworkImageCache } from '../../core/artworks/artwork-image-cache';
import type { Artwork, RejectionReasonId } from '../../core/models';
import { ArtworkError } from '../../core/repositories/artwork.repository';
import { ParentReviewService } from '../../core/services/parent-review.service';
import { ImageViewerComponent } from '../components/image-viewer/image-viewer.component';
import { ApproveDialogComponent } from '../dialogs/approve-dialog.component';
import { RejectDialogComponent } from '../dialogs/reject-dialog.component';

/**
 * Parent actions on their children's artworks: full-size preview, approve (after the privacy check;
 * publishes at once), not approve (predefined reason), take down, and permanent deletion.
 */
@Injectable({ providedIn: 'root' })
export class ReviewActionsService {
  private readonly review = inject(ParentReviewService);
  private readonly images = inject(ArtworkImageCache);
  private readonly alerts = inject(AlertController);
  private readonly modals = inject(ModalController);
  private readonly toasts = inject(ToastController);

  /** Artwork being changed (disables its buttons). */
  readonly busyId = signal<string | null>(null);

  async preview(artwork: Artwork): Promise<void> {
    let src: string;
    try {
      src = await this.images.url(artwork, 'image');
    } catch (error) {
      await this.toast(artworkErrorMessage(error), 'danger');
      return;
    }
    const modal = await this.modals.create({
      component: ImageViewerComponent,
      componentProps: {
        src,
        alt: artwork.title,
        caption: artwork.artist.name ? `${artwork.title} • ${artwork.artist.name}` : artwork.title,
      },
    });
    await modal.present();
  }

  async approve(artwork: Artwork): Promise<void> {
    const modal = await this.modals.create({
      component: ApproveDialogComponent,
      componentProps: { artworkTitle: artwork.title, childName: artwork.artist.name },
      cssClass: 'app-dialog',
    });
    await modal.present();
    const { role } = await modal.onDidDismiss();
    if (role !== 'confirm') return;
    await this.run(artwork, async () => {
      await this.review.approve(artwork);
      await this.toast(`نُشرت «${artwork.title}» في الاستكشاف`, 'success');
    });
  }

  async reject(artwork: Artwork): Promise<void> {
    const modal = await this.modals.create({
      component: RejectDialogComponent,
      componentProps: { artworkTitle: artwork.title, childName: artwork.artist.name },
      cssClass: 'app-dialog',
    });
    await modal.present();
    const { data, role } = await modal.onDidDismiss<{ reason: RejectionReasonId } | null>();
    if (role !== 'confirm' || !data) return;
    await this.run(artwork, async () => {
      await this.review.reject(artwork, data.reason);
      await this.toast(`لن تُنشر «${artwork.title}»، وستصل رسالة لطيفة لطفلك`, 'success');
    });
  }

  async unpublish(artwork: Artwork): Promise<void> {
    const ok = await this.confirm(
      'إيقاف النشر',
      `ستختفي «${artwork.title}» من الاستكشاف فورًا وتبقى في معرض طفلك. لا يمكن حذف ما سبق أن ظهر على أجهزة أخرى.`,
      'إيقاف النشر',
    );
    if (!ok) return;
    await this.run(artwork, async () => {
      await this.review.unpublish(artwork);
      await this.toast(`أُوقف نشر «${artwork.title}»`, 'success');
    });
  }

  async remove(artwork: Artwork): Promise<void> {
    const ok = await this.confirm(
      'حذف الرسمة نهائيًا',
      `ستُحذف «${artwork.title}» وصورتها نهائيًا ولا يمكن استرجاعها.`,
      'حذف نهائيًا',
    );
    if (!ok) return;
    await this.run(artwork, async () => {
      await this.review.remove(artwork.id);
      await this.toast(`حُذفت «${artwork.title}»`, 'success');
    });
  }

  private async run(artwork: Artwork, action: () => Promise<void>): Promise<void> {
    this.busyId.set(artwork.id);
    try {
      await action();
    } catch (error) {
      const message =
        error instanceof ArtworkError && error.code === 'not-found'
          ? 'هذه الرسمة حُذفت بالفعل.'
          : artworkErrorMessage(error);
      await this.toast(message, 'danger');
    } finally {
      this.busyId.set(null);
    }
  }

  private async confirm(header: string, message: string, ok: string): Promise<boolean> {
    const alert = await this.alerts.create({
      header,
      message,
      buttons: [
        { text: 'إلغاء', role: 'cancel' },
        { text: ok, role: 'destructive' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    return role === 'destructive';
  }

  private async toast(message: string, color: 'success' | 'danger'): Promise<void> {
    const toast = await this.toasts.create({ message, color, duration: 2500, position: 'top' });
    await toast.present();
  }
}
