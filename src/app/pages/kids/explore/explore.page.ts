import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import {
  ActionSheetController,
  IonContent,
  IonIcon,
  IonLabel,
  IonSearchbar,
  IonSegment,
  IonSegmentButton,
  ToastController,
} from '@ionic/angular';

import { artworkErrorMessage } from '../../../core/artworks/artwork-error-messages';
import { ARTWORK_CATEGORIES, categoryById } from '../../../core/constants/catalog';
import type { ArtworkCategoryId, ArtworkSort } from '../../../core/models';
import { ExploreStore } from '../../../core/state/explore.store';
import {
  ArtworkCardComponent,
  ButtonComponent,
  SafetyTipComponent,
  StateViewComponent,
  TopBarComponent,
} from '../../../shared';

const SORTS: readonly { id: ArtworkSort; label: string; icon: string }[] = [
  { id: 'recent', label: 'الأحدث', icon: 'time-outline' },
  { id: 'popular', label: 'الأكثر تشجيعًا', icon: 'heart-outline' },
];

/** Search texts the server accepts (titles are at most 40 characters). */
/** Same as the server limit (and the searchbar maxlength in the template). */
const MAX_QUERY = 40;

/**
 * Published artworks of all families (server-side search, sort and category). The feed is checked
 * again on every visit and when the app comes back to the foreground, so artworks that were
 * unpublished or removed meanwhile disappear.
 */
@Component({
  selector: 'app-explore',
  imports: [
    SafetyTipComponent,
    IonContent,
    IonIcon,
    IonLabel,
    IonSearchbar,
    IonSegment,
    IonSegmentButton,
    ArtworkCardComponent,
    ButtonComponent,
    StateViewComponent,
    TopBarComponent,
  ],
  templateUrl: './explore.page.html',
  styleUrl: './explore.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExplorePage {
  private readonly store = inject(ExploreStore);
  private readonly actionSheets = inject(ActionSheetController);
  private readonly toasts = inject(ToastController);

  protected readonly sorts = SORTS;
  protected readonly query = signal('');
  protected readonly sort = signal<ArtworkSort>('recent');
  protected readonly category = signal<ArtworkCategoryId | null>(null);
  protected readonly categoryLabel = computed(() => {
    const id = this.category();
    return id ? categoryById(id).label : null;
  });

  /** Reloads whenever the search, sort or category changes. */
  protected readonly feed = resource({
    params: () => ({ sort: this.sort(), category: this.category(), q: this.query().trim().slice(0, MAX_QUERY) }),
    loader: ({ params }) => this.store.load('explore', params),
  });
  protected readonly results = computed(() => this.store.items('explore'));
  protected readonly hasMore = computed(() => this.store.hasMore('explore'));
  protected readonly loadingMore = signal(false);

  protected readonly isFiltered = computed(() => !!this.query().trim() || !!this.category());

  /** Back on the screen: what is shared may have changed. */
  ionViewWillEnter(): void {
    if (this.store.loaded('explore')) void this.store.revalidate().catch(() => undefined);
  }

  protected onSearch(value: string | null | undefined): void {
    this.query.set(value ?? '');
  }

  protected onSortChange(value: unknown): void {
    if (SORTS.some((s) => s.id === value)) this.sort.set(value as ArtworkSort);
  }

  protected clearFilters(): void {
    this.query.set('');
    this.category.set(null);
    this.sort.set('recent');
  }

  protected async loadMore(): Promise<void> {
    if (this.loadingMore()) return;
    this.loadingMore.set(true);
    try {
      await this.store.loadMore('explore');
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

  protected async openFilters(): Promise<void> {
    const sheet = await this.actionSheets.create({
      header: 'اختر التصنيف',
      buttons: [
        { text: 'كل التصنيفات', icon: 'images-outline', handler: () => this.category.set(null) },
        ...ARTWORK_CATEGORIES.map((c) => ({
          text: c.label,
          icon: c.icon,
          cssClass: this.category() === c.id ? 'action-sheet-selected' : undefined,
          handler: () => this.category.set(c.id),
        })),
        { text: 'إلغاء', role: 'cancel', icon: 'close' },
      ],
    });
    await sheet.present();
  }
}
