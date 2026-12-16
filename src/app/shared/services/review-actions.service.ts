import { Injectable, inject, signal } from '@angular/core';
import { AlertController, ModalController, ToastController } from '@ionic/angular';

import { artworkErrorMessage } from '../../core/artworks/artwork-error-messages';
import { ArtworkImageCache } from '../../core/artworks/artwork-image-cache';
import type { Artwork } from '../../core/models';
import { ArtworkError } from '../../core/repositories/artwork.repository';
import { ParentReviewService } from '../../core/services/parent-review.service';
import { ImageViewerComponent } from '../components/image-viewer/image-viewer.component';

/**
 * Parent actions on their children's artworks: full-size preview and permanent deletion (after an
 * explicit confirmation). Approving and publishing belong to a later phase.
 */
@Injectable({ providedIn: 'root' })
export class ReviewActionsService {
  private readonly review = inject(ParentReviewService);
  private readonly images = inject(ArtworkImageCache);
  private readonly alerts = inject(AlertController);
  private readonly modals = inject(ModalController);
  private readonly toasts = inject(ToastController);

  /** Artwork being deleted (disables its buttons). */
  readonly busyId = signal<string | null>(null);

  async preview(artwork: Artwork): Promise<void> {
    let src = artwork.imageUrl;
    if (!src) {
      try {
        src = await this.images.url(artwork.id, 'image');
      } catch (error) {
        await this.toast(artworkErrorMessage(error), 'danger');
        return;
      }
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

  async remove(artwork: Artwork): Promise<void> {
    const alert = await this.alerts.create({
      header: 'حذف الرسمة نهائيًا',
      message: `ستُحذف «${artwork.title}» وصورتها نهائيًا ولا يمكن استرجاعها.`,
      buttons: [
        { text: 'إلغاء', role: 'cancel' },
        { text: 'حذف نهائيًا', role: 'destructive' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'destructive') return;

    this.busyId.set(artwork.id);
    try {
      await this.review.remove(artwork.id);
      await this.toast(`حُذفت «${artwork.title}»`, 'success');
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

  private async toast(message: string, color: 'success' | 'danger'): Promise<void> {
    const toast = await this.toasts.create({ message, color, duration: 2500, position: 'top' });
    await toast.present();
  }
}
