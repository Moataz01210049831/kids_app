import { ChangeDetectionStrategy, Component, computed, inject, input, resource, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AlertController, IonContent, IonIcon, ModalController, ToastController } from '@ionic/angular';

import { artworkErrorMessage } from '../../../core/artworks/artwork-error-messages';
import { ArtworkImageCache } from '../../../core/artworks/artwork-image-cache';
import { APP_ROUTES } from '../../../core/constants/app-brand';
import { REACTIONS, avatarById, categoryById, reactionById } from '../../../core/constants/catalog';
import { statusBadge } from '../../../core/domain/artwork-status';
import type { ReactionId } from '../../../core/models';
import { ArtworkError } from '../../../core/repositories/artwork.repository';
import { ArtworkNotFoundError, ArtworkStore } from '../../../core/state/artwork.store';
import { MyArtworksStore } from '../../../core/state/my-artworks.store';
import {
  type ArtworkEdit,
  ArtworkImageComponent,
  ButtonComponent,
  EditArtworkDialogComponent,
  ImageViewerComponent,
  NoticeComponent,
  RaysComponent,
  StateViewComponent,
  TimeAgoPipe,
  TopBarComponent,
} from '../../../shared';

/**
 * One artwork: a showcase sample (likes, saves, reactions) or one of the active child's own private
 * artworks (edit, delete). Private artworks are fetched from the API with the child's token.
 */
@Component({
  selector: 'app-artwork-details',
  imports: [
    IonContent,
    IonIcon,
    ArtworkImageComponent,
    ButtonComponent,
    NoticeComponent,
    RaysComponent,
    StateViewComponent,
    TimeAgoPipe,
    TopBarComponent,
  ],
  templateUrl: './artwork-details.page.html',
  styleUrl: './artwork-details.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ArtworkDetailsPage {
  /** Route param (`explore/:id`), bound by withComponentInputBinding. */
  readonly id = input.required<string>();

  private readonly store = inject(ArtworkStore);
  private readonly mine = inject(MyArtworksStore);
  private readonly images = inject(ArtworkImageCache);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastController);
  private readonly alerts = inject(AlertController);
  private readonly modals = inject(ModalController);

  protected readonly reactionOptions = REACTIONS;
  protected readonly reactionById = reactionById;
  protected readonly avatarById = avatarById;
  protected readonly categoryById = categoryById;

  protected readonly request = resource({
    params: () => this.id(),
    loader: ({ params }) => (this.store.find(params) ? this.store.fetchById(params) : this.mine.get(params)),
  });
  protected readonly notFound = computed(() => {
    const error = this.request.error();
    return error instanceof ArtworkNotFoundError || (error instanceof ArtworkError && error.code === 'not-found');
  });

  /** Live copy (likes, edits change after the request resolves). */
  protected readonly artwork = computed(() => {
    if (!this.request.hasValue()) return null;
    const loaded = this.request.value();
    return this.store.find(loaded.id) ?? this.mine.find(loaded.id) ?? loaded;
  });
  protected readonly isPrivate = computed(() => this.artwork()?.visibility === 'private');
  protected readonly backHref = computed(() => (this.isPrivate() ? APP_ROUTES.me : APP_ROUTES.explore));
  protected readonly artistAvatar = computed(() => {
    const art = this.artwork();
    return art ? avatarById(art.artist.avatarId) : null;
  });
  protected readonly isPublished = computed(() => this.artwork()?.status === 'approved' && !this.isPrivate());
  protected readonly liked = computed(() => this.store.isLiked(this.id()));
  protected readonly saved = computed(() => this.store.isSaved(this.id()));
  protected readonly reactions = computed(() => this.store.reactionsFor(this.id()));
  protected readonly myReactions = computed(() => this.store.myReactions(this.id()));
  protected readonly busy = signal(false);

  protected readonly statusBadge = statusBadge;

  protected async openViewer(): Promise<void> {
    const art = this.artwork();
    if (!art) return;
    let src = art.imageUrl;
    if (!src) {
      try {
        src = await this.images.url(art.id, 'image');
      } catch (error) {
        await this.toast(artworkErrorMessage(error), 'danger');
        return;
      }
    }
    const modal = await this.modals.create({
      component: ImageViewerComponent,
      componentProps: { src, alt: art.title },
    });
    await modal.present();
  }

  protected async edit(): Promise<void> {
    const art = this.artwork();
    if (!art || this.busy()) return;
    const modal = await this.modals.create({
      component: EditArtworkDialogComponent,
      componentProps: { artwork: { title: art.title, description: art.description, category: art.category } },
      cssClass: 'app-dialog',
    });
    await modal.present();
    const { data, role } = await modal.onDidDismiss<ArtworkEdit | null>();
    if (role !== 'confirm' || !data) return;
    await this.run(async () => {
      await this.mine.update(art.id, data);
      this.request.reload();
      await this.toast('حُفظت التعديلات ✅', 'success');
    });
  }

  protected async remove(): Promise<void> {
    const art = this.artwork();
    if (!art || this.busy()) return;
    const alert = await this.alerts.create({
      header: 'حذف الرسمة',
      message: `هل تريد حذف «${art.title}» نهائيًا؟ لا يمكن استرجاعها بعد الحذف.`,
      buttons: [
        { text: 'إلغاء', role: 'cancel' },
        { text: 'حذف نهائيًا', role: 'destructive' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'destructive') return;
    await this.run(async () => {
      await this.mine.remove(art.id);
      await this.toast(`حُذفت «${art.title}»`, 'success');
      await this.router.navigateByUrl(APP_ROUTES.me);
    });
  }

  protected toggleLike(): void {
    this.store.toggleLike(this.id());
  }

  protected toggleSave(): void {
    this.store.toggleSave(this.id());
  }

  protected async sendReaction(id: ReactionId): Promise<void> {
    const added = this.store.react(this.id(), id);
    const reaction = reactionById(id);
    await this.toast(
      added ? `أرسلت تشجيعًا: ${reaction.label} ${reaction.emoji}` : `شِلت التشجيع: ${reaction.label} ${reaction.emoji}`,
      'primary',
    );
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await action();
    } catch (error) {
      await this.toast(artworkErrorMessage(error), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  private async toast(message: string, color: 'primary' | 'success' | 'danger'): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 2200, position: 'top', color });
    await toast.present();
  }
}
