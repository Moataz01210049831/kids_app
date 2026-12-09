import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import {
  ActionSheetController,
  IonContent,
  IonIcon,
  IonLabel,
  IonSearchbar,
  IonSegment,
  IonSegmentButton,
} from '@ionic/angular';

import { ARTWORK_CATEGORIES, categoryById } from '../../../core/constants/catalog';
import type { Artwork, ArtworkCategoryId, ArtworkSort } from '../../../core/models';
import { ArtworkStore } from '../../../core/state/artwork.store';
import { ArtworkCardComponent, StateViewComponent, TopBarComponent } from '../../../shared';

const SORTS: readonly { id: ArtworkSort; label: string; icon: string }[] = [
  { id: 'latest', label: 'الأحدث', icon: 'time-outline' },
  { id: 'popular', label: 'الأكثر إعجابًا', icon: 'heart-outline' },
  { id: 'featured', label: 'المميزة', icon: 'star-outline' },
];

/** Arabic-friendly search: ignores case, diacritics and hamza/ta-marbuta variants. */
function normalize(text: string): string {
  return text.toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').trim();
}

@Component({
  selector: 'app-explore',
  imports: [
    IonContent,
    IonIcon,
    IonLabel,
    IonSearchbar,
    IonSegment,
    IonSegmentButton,
    ArtworkCardComponent,
    StateViewComponent,
    TopBarComponent,
  ],
  templateUrl: './explore.page.html',
  styleUrl: './explore.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExplorePage {
  private readonly store = inject(ArtworkStore);
  private readonly actionSheets = inject(ActionSheetController);

  protected readonly sorts = SORTS;
  protected readonly query = signal('');
  protected readonly sort = signal<ArtworkSort>('latest');
  protected readonly category = signal<ArtworkCategoryId | null>(null);
  protected readonly categoryLabel = computed(() => {
    const id = this.category();
    return id ? categoryById(id).label : null;
  });

  /** Public (approved) artworks from the mock API. */
  protected readonly feed = resource({ loader: () => this.store.fetchPublished() });

  protected readonly results = computed<Artwork[]>(() => {
    if (!this.feed.hasValue()) return [];
    const q = normalize(this.query());
    const category = this.category();
    const list = this.feed
      .value()
      .map((a) => this.store.find(a.id) ?? a)
      .filter((a) => a.status === 'approved')
      .filter((a) => !category || a.category === category)
      .filter((a) => !q || normalize(`${a.title} ${a.artist.name}`).includes(q));

    switch (this.sort()) {
      case 'popular':
        return [...list].sort((a, b) => b.likes - a.likes);
      case 'featured':
        return list.filter((a) => a.featured);
      default:
        return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
  });

  protected readonly isFiltered = computed(
    () => !!this.query().trim() || !!this.category() || this.sort() === 'featured',
  );

  protected isLiked(id: string): boolean {
    return this.store.isLiked(id);
  }

  protected isSaved(id: string): boolean {
    return this.store.isSaved(id);
  }

  protected toggleSave(id: string): void {
    this.store.toggleSave(id);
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
    this.sort.set('latest');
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
