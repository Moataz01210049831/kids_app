import type { ElementRef } from '@angular/core';
import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import {
  AlertController,
  type InfiniteScrollCustomEvent,
  IonContent,
  IonIcon,
  IonInfiniteScroll,
  IonInfiniteScrollContent,
  IonModal,
  NavController,
} from '@ionic/angular';

import { APP_ROUTES } from '../../core/constants/app-brand';
import { PageHeaderComponent, StateViewComponent } from '../../shared';
import { coloringEditorRoute } from '../coloring.routes-constants';
import { DraftCardComponent } from '../components/draft-card.component';
import { TemplateCardComponent } from '../components/template-card.component';
import {
  CATEGORY_LABELS,
  COLORING_CATEGORIES,
  COLORING_DIFFICULTIES,
  DIFFICULTY_LABELS,
  type ColoringCategory,
  type ColoringDifficulty,
  type ColoringTemplateSummary,
  templateKey,
} from '../data/coloring.types';
import { ColoringCacheService } from '../state/coloring-cache.service';
import { ColoringDraftsStore } from '../state/coloring-drafts.store';
import { ColoringLibraryStore } from '../state/coloring-library.store';
import type { ColoringDraft } from '../storage/coloring-db';

/** عالم الألوان: the library (from the server, kept for offline use) and the child's drafts. */
@Component({
  selector: 'app-coloring-world',
  imports: [
    IonContent,
    IonIcon,
    IonInfiniteScroll,
    IonInfiniteScrollContent,
    IonModal,
    PageHeaderComponent,
    StateViewComponent,
    TemplateCardComponent,
    DraftCardComponent,
  ],
  templateUrl: './coloring-world.page.html',
  styleUrl: './coloring-world.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ColoringWorldPage {
  private readonly nav = inject(NavController);
  private readonly alerts = inject(AlertController);
  private readonly route = inject(ActivatedRoute);
  protected readonly library = inject(ColoringLibraryStore);
  protected readonly drafts = inject(ColoringDraftsStore);
  private readonly cache = inject(ColoringCacheService);
  private readonly draftsSection = viewChild<ElementRef<HTMLElement>>('draftsSection');
  private readonly sheet = viewChild(IonModal);

  protected readonly homeRoute = APP_ROUTES.kidHome;
  protected readonly categories = COLORING_CATEGORIES.map((id) => ({ id, ...CATEGORY_LABELS[id] }));
  protected readonly difficulties = COLORING_DIFFICULTIES.map((id) => ({ id, label: DIFFICULTY_LABELS[id] }));
  protected readonly difficultyLabels = DIFFICULTY_LABELS;
  protected readonly categoryLabels = CATEGORY_LABELS;
  protected readonly filter = this.library.filter;
  protected readonly offlineKeys = this.cache.offlineKeys;
  protected readonly selected = signal<ColoringTemplateSummary | null>(null);
  protected readonly selectedPreview = signal<string | null>(null);

  /** slug → the child's draft (newest version first). */
  private readonly draftBySlug = computed(() => {
    const map = new Map<string, ColoringDraft>();
    for (const d of this.drafts.drafts()) if (!map.has(d.slug)) map.set(d.slug, d);
    return map;
  });
  protected readonly selectedDraft = computed(() => {
    const t = this.selected();
    return t ? (this.draftBySlug().get(t.id) ?? null) : null;
  });
  protected readonly selectedOffline = computed(() => {
    const t = this.selected();
    return !!t && this.offlineKeys().has(templateKey(t.id, t.version));
  });
  /** A new drawing needs the network unless the model is on the device (drafts always open). */
  protected readonly canStart = computed(() => !this.library.offline() || this.selectedOffline());

  ionViewWillEnter(): void {
    void this.cache.ensureOfflineKeys();
    void this.drafts.load().then(() => {
      if (this.route.snapshot.queryParamMap.get('drafts')) {
        setTimeout(
          () => this.draftsSection()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' }),
          150,
        );
      }
    });
    void this.library.reload();
  }

  protected hasDraft(slug: string): boolean {
    return this.draftBySlug().has(slug);
  }

  protected isOffline(t: ColoringTemplateSummary): boolean {
    return this.offlineKeys().has(templateKey(t.id, t.version));
  }

  protected setCategory(category: ColoringCategory | null): void {
    void this.library.setFilter({ ...this.filter(), category });
  }

  protected setDifficulty(difficulty: ColoringDifficulty | null): void {
    void this.library.setFilter({ ...this.filter(), difficulty });
  }

  protected async loadMore(event: InfiniteScrollCustomEvent): Promise<void> {
    await this.library.loadMore();
    await event.target.complete();
  }

  protected open(template: ColoringTemplateSummary): void {
    this.selected.set(template);
    this.selectedPreview.set(null);
    if (template.hasPreview) {
      void this.cache.previewUrl(template.id, template.version).then((url) => {
        if (this.selected() === template) this.selectedPreview.set(url);
      });
    }
  }

  protected closeSheet(): void {
    this.selected.set(null);
  }

  protected continueDraft(draft: ColoringDraft): void {
    void this.openEditor(draft.slug, draft.version);
  }

  /** A new drawing of the current version. A draft of that same version is replaced (after asking). */
  protected async startNew(template: ColoringTemplateSummary): Promise<void> {
    const draft = this.selectedDraft();
    if (draft && draft.version === template.version) {
      const confirmed = await this.confirm(
        'رسمة جديدة',
        'سنحذف تلوينك الحالي لهذه الرسمة. هل تريد البدء من جديد؟',
        'ابدأ من جديد',
      );
      if (!confirmed) return;
      await this.drafts.remove(draft.slug, draft.version);
    }
    await this.openEditor(template.id, template.version);
  }

  /** The sheet is closed first: an inline modal left open would stay over the editor page. */
  private async openEditor(slug: string, version: number): Promise<void> {
    await this.sheet()
      ?.dismiss()
      .catch(() => undefined);
    this.selected.set(null);
    await this.nav.navigateForward(coloringEditorRoute(slug, version));
  }

  protected async removeDraft(draft: ColoringDraft): Promise<void> {
    const confirmed = await this.confirm('حذف المسودة', `هل تريد حذف تلوين «${draft.title}» من هذا الجهاز؟`, 'حذف');
    if (confirmed) await this.drafts.remove(draft.slug, draft.version);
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
    return (await alert.onDidDismiss()).role === 'destructive';
  }
}
