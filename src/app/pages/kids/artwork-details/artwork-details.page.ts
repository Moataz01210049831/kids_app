import { ChangeDetectionStrategy, Component, computed, inject, input, resource, signal } from '@angular/core';
import { IonContent, IonIcon, IonModal, ToastController } from '@ionic/angular';

import { APP_ROUTES } from '../../../core/constants/app-brand';
import { REACTIONS, avatarById, reactionById } from '../../../core/constants/catalog';
import type { ReactionId } from '../../../core/models';
import { ArtworkNotFoundError, ArtworkStore } from '../../../core/state/artwork.store';
import {
  ButtonComponent,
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
    IonModal,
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
  protected readonly myReaction = computed(() => this.store.myReaction(this.id()));

  protected readonly viewerOpen = signal(false);

  protected toggleLike(): void {
    this.store.toggleLike(this.id());
  }

  protected toggleSave(): void {
    this.store.toggleSave(this.id());
  }

  protected async sendReaction(id: ReactionId): Promise<void> {
    this.store.react(this.id(), id);
    const reaction = reactionById(id);
    const toast = await this.toasts.create({
      message: `أرسلت تشجيعًا: ${reaction.label} ${reaction.emoji}`,
      duration: 1800,
      position: 'top',
      color: 'primary',
    });
    await toast.present();
  }
}
