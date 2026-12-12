import { ChangeDetectionStrategy, Component, computed, inject, input, resource } from '@angular/core';
import { IonContent, IonIcon, ModalController, ToastController } from '@ionic/angular';

import { APP_ROUTES } from '../../../core/constants/app-brand';
import { REACTIONS, avatarById, reactionById } from '../../../core/constants/catalog';
import { statusBadge } from '../../../core/domain/artwork-status';
import type { ReactionId } from '../../../core/models';
import { ArtworkNotFoundError, ArtworkStore } from '../../../core/state/artwork.store';
import {
  ButtonComponent,
  ImageViewerComponent,
  NoticeComponent,
  RaysComponent,
  StateViewComponent,
  TimeAgoPipe,
  TopBarComponent,
} from '../../../shared';

@Component({
  selector: 'app-artwork-details',
  imports: [
    IonContent,
    IonIcon,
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
  private readonly toasts = inject(ToastController);

  protected readonly exploreRoute = APP_ROUTES.explore;
  protected readonly reactionOptions = REACTIONS;
  protected readonly reactionById = reactionById;
  protected readonly avatarById = avatarById;

  protected readonly request = resource({
    params: () => this.id(),
    loader: ({ params }) => this.store.fetchById(params),
  });
  protected readonly notFound = computed(() => this.request.error() instanceof ArtworkNotFoundError);

  /** Live copy (likes change after the request resolves). */
  protected readonly artwork = computed(() => {
    if (!this.request.hasValue()) return null;
    const loaded = this.request.value();
    return this.store.find(loaded.id) ?? loaded;
  });
  protected readonly artistAvatar = computed(() => {
    const art = this.artwork();
    return art ? avatarById(art.artist.avatarId) : null;
  });
  protected readonly isPublished = computed(() => this.artwork()?.status === 'approved');
  protected readonly liked = computed(() => this.store.isLiked(this.id()));
  protected readonly saved = computed(() => this.store.isSaved(this.id()));
  protected readonly reactions = computed(() => this.store.reactionsFor(this.id()));
  protected readonly myReactions = computed(() => this.store.myReactions(this.id()));

  protected readonly statusBadge = statusBadge;
  private readonly modals = inject(ModalController);

  protected async openViewer(): Promise<void> {
    const art = this.artwork();
    if (!art) return;
    const modal = await this.modals.create({
      component: ImageViewerComponent,
      componentProps: { src: art.imageUrl, alt: art.title },
    });
    await modal.present();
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
    const toast = await this.toasts.create({
      message: added
        ? `أرسلت تشجيعًا: ${reaction.label} ${reaction.emoji}`
        : `شِلت التشجيع: ${reaction.label} ${reaction.emoji}`,
      duration: 1800,
      position: 'top',
      color: 'primary',
    });
    await toast.present();
  }
}
