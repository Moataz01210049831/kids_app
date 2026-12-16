import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, ToastController } from '@ionic/angular';

import { artworkErrorMessage } from '../../../core/artworks/artwork-error-messages';
import { APP_ROUTES, artworkRoute } from '../../../core/constants/app-brand';
import { ageGroupById, avatarById, rejectionReasonById } from '../../../core/constants/catalog';
import { statusBadge } from '../../../core/domain/artwork-status';
import type { Artwork } from '../../../core/models';
import { ChildrenStore } from '../../../core/state/children.store';
import { MyArtworksStore } from '../../../core/state/my-artworks.store';
import { ArtworkImageComponent, ButtonComponent, StateViewComponent, TopBarComponent } from '../../../shared';

/** The child's own space: their artworks and where each one is in sharing, from the API. */
@Component({
  selector: 'app-me',
  imports: [
    RouterLink,
    IonContent,
    IonIcon,
    ArtworkImageComponent,
    ButtonComponent,
    StateViewComponent,
    TopBarComponent,
  ],
  templateUrl: './me.page.html',
  styleUrl: './me.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MePage {
  private readonly children = inject(ChildrenStore);
  private readonly artworks = inject(MyArtworksStore);
  private readonly toasts = inject(ToastController);

  protected readonly statusBadge = statusBadge;
  protected readonly artworkRoute = artworkRoute;
  protected readonly routes = APP_ROUTES;

  protected readonly profile = computed(() => {
    const child = this.children.activeChild();
    if (!child) return null;
    return { name: child.nickname, age: ageGroupById(child.ageGroup).short, avatar: avatarById(child.avatarId) };
  });

  /** Reloaded on every visit (a new artwork may have been added meanwhile). */
  protected readonly loader = resource({ loader: () => this.artworks.load() });
  protected readonly mine = this.artworks.items;
  protected readonly hasMore = this.artworks.hasMore;
  protected readonly loadingMore = signal(false);

  /** The kind words the child reads when the parent did not approve sharing. */
  protected rejection(art: Artwork): string | null {
    const p = art.publication;
    return p?.state === 'rejected' && p.rejectionReason ? rejectionReasonById(p.rejectionReason).forChild : null;
  }

  ionViewWillEnter(): void {
    if (this.artworks.loaded()) this.loader.reload();
  }

  protected async loadMore(): Promise<void> {
    if (this.loadingMore()) return;
    this.loadingMore.set(true);
    try {
      await this.artworks.loadMore();
    } catch (error) {
      const toast = await this.toasts.create({
        message: artworkErrorMessage(error),
        color: 'danger',
        duration: 2500,
        position: 'top',
      });
      await toast.present();
    } finally {
      this.loadingMore.set(false);
    }
  }
}
