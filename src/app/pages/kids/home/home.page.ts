import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';

import { APP_ROUTES, artworkRoute } from '../../../core/constants/app-brand';
import { ChildrenStore } from '../../../core/state/children.store';
import { ExploreStore } from '../../../core/state/explore.store';
import {
  ArtworkImageComponent,
  LikeBadgeComponent,
  RaysComponent,
  StateViewComponent,
  TopBarComponent,
} from '../../../shared';

/** How many of the most-cheered published artworks the carousel shows. */
const POPULAR_COUNT = 5;

interface HomeTile {
  label: string;
  image: string;
  link: string;
  tone: 'blue' | 'purple' | 'peach';
}

@Component({
  selector: 'app-kid-home',
  imports: [
    RouterLink,
    IonContent,
    IonIcon,
    ArtworkImageComponent,
    LikeBadgeComponent,
    RaysComponent,
    StateViewComponent,
    TopBarComponent,
  ],
  templateUrl: './home.page.html',
  styleUrl: './home.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomePage {
  private readonly explore = inject(ExploreStore);
  private readonly children = inject(ChildrenStore);

  protected readonly routes = APP_ROUTES;
  protected readonly artworkRoute = artworkRoute;
  protected readonly childName = computed(() => this.children.activeChild()?.nickname ?? '');

  /** The most-cheered published artworks (Explore API, checked again on every visit). */
  protected readonly feed = resource({
    loader: () => this.explore.load('home', { sort: 'popular', limit: POPULAR_COUNT }),
  });
  protected readonly featured = computed(() => this.explore.items('home'));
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

  ionViewWillEnter(): void {
    if (this.explore.loaded('home')) void this.explore.revalidate().catch(() => undefined);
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
}
