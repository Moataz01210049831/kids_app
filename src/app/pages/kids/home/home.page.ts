import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, ToastController } from '@ionic/angular';

import { APP_ROUTES, artworkRoute } from '../../../core/constants/app-brand';
import { ArtworkStore } from '../../../core/state/artwork.store';
import { ChildrenStore } from '../../../core/state/children.store';
import { LikeBadgeComponent, RaysComponent, StateViewComponent, TopBarComponent } from '../../../shared';

interface HomeTile {
  label: string;
  image: string;
  link: string;
  tone: 'blue' | 'purple' | 'peach';
}

@Component({
  selector: 'app-kid-home',
  imports: [RouterLink, IonContent, IonIcon, LikeBadgeComponent, RaysComponent, StateViewComponent, TopBarComponent],
  templateUrl: './home.page.html',
  styleUrl: './home.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomePage {
  private readonly artworks = inject(ArtworkStore);
  private readonly children = inject(ChildrenStore);
  private readonly toasts = inject(ToastController);

  protected readonly routes = APP_ROUTES;
  protected readonly artworkRoute = artworkRoute;
  protected readonly childName = computed(() => this.children.activeChild()?.nickname ?? '');

  /** Featured artworks from the (mock) API; likes stay live through the store. */
  protected readonly feed = resource({ loader: () => this.artworks.fetchPublished() });
  protected readonly featured = computed(() => {
    if (!this.feed.hasValue()) return [];
    return this.feed
      .value()
      .filter((a) => a.featured)
      .map((a) => this.artworks.find(a.id) ?? a);
  });
  protected readonly activeSlide = signal(0);

  protected readonly tiles: readonly HomeTile[] = [
    {
      label: 'استكشاف الإبداعات',
      image: 'assets/images/home/tile-explore.jpg',
      link: APP_ROUTES.explore,
      tone: 'blue',
    },
    { label: 'أضف إبداعك', image: 'assets/images/home/tile-create.jpg', link: APP_ROUTES.create, tone: 'purple' },
    { label: 'التحديات', image: 'assets/images/home/tile-challenges.jpg', link: APP_ROUTES.challenges, tone: 'peach' },
  ];

  protected isLiked(id: string): boolean {
    return this.artworks.isLiked(id);
  }

  /** Scroll-snap carousel: the dot follows the slide in view (scrollLeft is negative in RTL). */
  protected onCarouselScroll(track: HTMLElement): void {
    const index = Math.round(Math.abs(track.scrollLeft) / track.clientWidth);
    this.activeSlide.set(index);
  }

  protected goToSlide(track: HTMLElement, index: number): void {
    const slide = track.children.item(index) as HTMLElement | null;
    slide?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' });
  }

  /** TODO: notifications (parent approvals, new reactions) once the API exists. */
  protected async openNotifications(): Promise<void> {
    const toast = await this.toasts.create({
      message: 'لا توجد إشعارات جديدة',
      duration: 2000,
      position: 'top',
      color: 'primary',
    });
    await toast.present();
  }
}
