import type { OnInit } from '@angular/core';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { App } from '@capacitor/app';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { AlertController, IonContent, IonIcon, IonSpinner, NavController } from '@ionic/angular';

import { COLORING_ROUTES } from '../coloring.routes-constants';
import { ColorPaletteComponent, type PaletteChoice } from '../components/color-palette.component';
import { ProgressRingComponent } from '../components/progress-ring.component';
import { ColoringError, type ColoringModel } from '../data/coloring.types';
import { ColoringDocument } from '../engine/coloring-document';
import { resolveTap } from '../engine/hit-test';
import { ColoringSvgComponent } from '../render/coloring-svg.component';
import { ColoringViewportComponent, type TapEvent } from '../render/coloring-viewport.component';
import { ColoringCacheService } from '../state/coloring-cache.service';
import { ColoringDraftsStore, type DraftSaveResult } from '../state/coloring-drafts.store';
import { ColoringLibraryStore } from '../state/coloring-library.store';

/** Draft writes wait this long after the last change (and happen at once when the app is left). */
const SAVE_DELAY_MS = 1500;
/** Finger tolerance in screen pixels (converted to template units at the current zoom). */
const TAP_INNER_PX = 4;
const TAP_OUTER_PX = 12;
const RECENT_MAX = 8;

type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | DraftSaveResult | 'error';

@Component({
  selector: 'app-coloring-editor',
  imports: [
    IonContent,
    IonIcon,
    IonSpinner,
    ColorPaletteComponent,
    ColoringSvgComponent,
    ColoringViewportComponent,
    ProgressRingComponent,
  ],
  templateUrl: './coloring-editor.page.html',
  styleUrl: './coloring-editor.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ColoringEditorPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly nav = inject(NavController);
  private readonly alerts = inject(AlertController);
  private readonly cache = inject(ColoringCacheService);
  private readonly drafts = inject(ColoringDraftsStore);
  private readonly library = inject(ColoringLibraryStore);
  private readonly destroyRef = inject(DestroyRef);

  private readonly svg = viewChild(ColoringSvgComponent);
  protected readonly viewport = viewChild(ColoringViewportComponent);

  protected readonly slug = this.route.snapshot.paramMap.get('slug') ?? '';
  protected readonly version = Number(this.route.snapshot.paramMap.get('version'));

  protected readonly model = signal<ColoringModel | null>(null);
  protected readonly loadError = signal<ColoringError['code'] | null>(null);
  protected readonly title = signal('');
  protected readonly fills = signal<Record<string, string>>({});
  protected readonly canUndo = signal(false);
  protected readonly canRedo = signal(false);
  protected readonly progress = signal(0);
  protected readonly selected = signal<PaletteChoice>('#e53935');
  protected readonly recent = signal<string[]>([]);
  protected readonly candidates = signal<string[]>([]);
  protected readonly hint = signal<string | null>(null);
  protected readonly saveState = signal<SaveState>('idle');
  protected readonly persistent = this.drafts.persistent;
  protected readonly complete = computed(() => this.progress() >= 1);
  protected readonly progressLabel = computed(() => `${Math.round(this.progress() * 100)}%`);

  private doc: ColoringDocument | null = null;
  private hasDraft = false;
  private dirty = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private hintTimer: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<void> | null = null;

  constructor() {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') void this.flush();
    };
    document.addEventListener('visibilitychange', onHidden);
    let pause: PluginListenerHandle | null = null;
    if (Capacitor.isNativePlatform()) {
      void App.addListener('pause', () => void this.flush()).then((handle) => (pause = handle));
    }
    this.destroyRef.onDestroy(() => {
      document.removeEventListener('visibilitychange', onHidden);
      void pause?.remove();
      if (this.hintTimer) clearTimeout(this.hintTimer);
      void this.flush();
    });
  }

  ngOnInit(): void {
    void this.load();
  }

  ionViewWillLeave(): void {
    void this.flush();
  }

  protected async load(): Promise<void> {
    this.loadError.set(null);
    if (!/^[a-z0-9-]{3,40}$/.test(this.slug) || !Number.isInteger(this.version) || this.version < 1) {
      this.loadError.set('not-found');
      return;
    }
    try {
      const [draft, model] = await Promise.all([
        this.drafts.get(this.slug, this.version).catch(() => null),
        this.cache.model(this.slug, this.version),
      ]);
      this.doc = new ColoringDocument(new Set(model.regions.map((r) => r.id)), draft?.fills ?? {});
      this.hasDraft = !!draft;
      this.recent.set(draft?.recent ?? []);
      if (draft?.recent[0]) this.selected.set(draft.recent[0]);
      this.title.set(draft?.title || this.library.find(this.slug)?.titleAr || 'رسمة للتلوين');
      this.model.set(model);
      this.sync();
      if (draft) this.saveState.set('saved');
    } catch (error) {
      this.loadError.set(error instanceof ColoringError ? error.code : 'unknown');
    }
  }

  // ---------- coloring ----------

  protected onTap(tap: TapEvent): void {
    const svg = this.svg();
    if (!this.doc || !svg) return;
    const point = svg.toTemplate(tap.clientX, tap.clientY);
    if (!point) return;
    const result = resolveTap(svg.regionAt, point.x, point.y, {
      inner: TAP_INNER_PX / point.pxPerUnit,
      outer: TAP_OUTER_PX / point.pxPerUnit,
    });
    if (result.kind === 'region') {
      this.clearHint();
      if (this.doc.fill(result.id, this.selected())) this.changed();
    } else if (result.kind === 'ambiguous') {
      // Never guess between neighbors: show them and ask for a more precise tap.
      this.candidates.set(result.candidates);
      this.showHint(
        this.viewport()?.zoomed() ? 'المس في وسط الجزء الذي تريد تلوينه' : 'المكان صغير! كبّر الرسمة ثم المس الجزء',
      );
    }
  }

  protected pick(choice: PaletteChoice): void {
    this.selected.set(choice);
    if (choice) this.recent.update((list) => [choice, ...list.filter((c) => c !== choice)].slice(0, RECENT_MAX));
  }

  protected undo(): void {
    if (this.doc?.undo()) this.changed();
  }

  protected redo(): void {
    if (this.doc?.redo()) this.changed();
  }

  protected async reset(): Promise<void> {
    if (!this.doc || this.doc.isEmpty) return;
    const alert = await this.alerts.create({
      header: 'البدء من جديد',
      message: 'هل تريد مسح كل الألوان؟ يمكنك التراجع بعدها.',
      buttons: [
        { text: 'إلغاء', role: 'cancel' },
        { text: 'مسح الألوان', role: 'destructive', handler: () => this.doc?.reset() && this.changed() },
      ],
    });
    await alert.present();
  }

  protected async saveAndExit(): Promise<void> {
    await this.flush();
    await this.nav.navigateBack(COLORING_ROUTES.library);
  }

  protected openDrafts(): void {
    void this.nav.navigateBack(COLORING_ROUTES.library, { queryParams: { drafts: 1 } });
  }

  protected retrySave(): void {
    this.dirty = true;
    void this.flush();
  }

  private changed(): void {
    this.sync();
    this.dirty = true;
    this.saveState.set('pending');
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  private sync(): void {
    const doc = this.doc;
    if (!doc) return;
    this.fills.set(doc.snapshot());
    this.canUndo.set(doc.canUndo);
    this.canRedo.set(doc.canRedo);
    this.progress.set(doc.progress);
  }

  /**
   * Writes the draft now. The coloring stays in memory whatever happens: a full device or the draft limit
   * only shows a notice, and the next change (or "retry") tries again.
   */
  private async flush(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.saving) await this.saving;
    const doc = this.doc;
    if (!this.dirty || !doc) return;
    // An untouched template does not become a draft.
    if (doc.isEmpty && !this.hasDraft) {
      this.dirty = false;
      this.saveState.set('idle');
      return;
    }
    this.dirty = false;
    this.saveState.set('saving');
    this.saving = (async () => {
      let result: SaveState;
      try {
        result = await this.drafts.save({
          slug: this.slug,
          version: this.version,
          title: this.title(),
          fills: doc.snapshot(),
          recent: this.recent(),
          regionCount: doc.regionCount,
        });
      } catch {
        result = 'error';
      }
      if (result === 'saved') this.hasDraft = true;
      else this.dirty = true;
      this.saveState.set(result);
    })();
    try {
      await this.saving;
    } finally {
      this.saving = null;
    }
  }

  private showHint(text: string): void {
    this.hint.set(text);
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => this.clearHint(), 2200);
  }

  private clearHint(): void {
    this.hint.set(null);
    this.candidates.set([]);
  }
}
