import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';

import type { ColoringModel } from '../data/coloring.types';
import { ColoringSvgComponent } from '../render/coloring-svg.component';
import { ColoringCacheService } from '../state/coloring-cache.service';
import type { ColoringDraft } from '../storage/coloring-db';

/** "أكمل التلوين": the child's own drawing so far, drawn from the cached model and the draft's colors. */
@Component({
  selector: 'app-draft-card',
  imports: [IonIcon, ColoringSvgComponent],
  template: `
    <button
      type="button"
      class="draft"
      (click)="opened.emit(draft())"
      [attr.aria-label]="'أكمل تلوين ' + draft().title"
    >
      <span class="draft__media">
        @if (model(); as m) {
          <app-coloring-svg [model]="m" [fills]="draft().fills" [label]="draft().title" />
        } @else {
          <ion-icon name="color-palette-outline" aria-hidden="true" />
        }
      </span>
      <span class="draft__title">{{ draft().title }}</span>
      <span class="draft__bar" aria-hidden="true"><span [style.width.%]="percent()"></span></span>
      <span class="draft__meta">{{ percent() }}٪ ملوّنة</span>
    </button>
    <button
      type="button"
      class="draft__remove"
      [attr.aria-label]="'حذف مسودة ' + draft().title"
      (click)="removed.emit(draft())"
    >
      <ion-icon name="close" aria-hidden="true" />
    </button>
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      flex: none;
      width: 132px;
    }
    .draft {
      display: flex;
      flex-direction: column;
      width: 100%;
      margin: 0;
      padding: 6px 6px 10px;
      border: 1px solid #e7e1f5;
      border-radius: 20px;
      background: #fff;
      color: inherit;
      font: inherit;
      text-align: start;
      box-shadow: 0 6px 20px rgba(42, 31, 77, 0.08);
      cursor: pointer;
    }
    .draft__media {
      display: grid;
      place-items: center;
      aspect-ratio: 4 / 5;
      overflow: hidden;
      border-radius: 14px;
      background: #f5effd;
      color: #7b3fe4;
      font-size: 34px;
      pointer-events: none;
    }
    .draft__title {
      margin-top: 6px;
      overflow: hidden;
      color: #2a0a6e;
      font-size: 14px;
      font-weight: 800;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .draft__bar {
      height: 6px;
      margin-top: 6px;
      overflow: hidden;
      border-radius: 999px;
      background: #ece3fd;
    }
    .draft__bar span {
      display: block;
      height: 100%;
      border-radius: inherit;
      background: #7b3fe4;
    }
    .draft__meta {
      margin-top: 3px;
      color: #6e6790;
      font-size: 12px;
      font-weight: 700;
    }
    .draft__remove {
      position: absolute;
      inset-block-start: -6px;
      inset-inline-end: -6px;
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      margin: 0;
      padding: 0;
      border: 2px solid #fff;
      border-radius: 50%;
      background: #6e6790;
      color: #fff;
      font-size: 16px;
      cursor: pointer;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DraftCardComponent {
  private readonly cache = inject(ColoringCacheService);
  readonly draft = input.required<ColoringDraft>();
  readonly opened = output<ColoringDraft>();
  readonly removed = output<ColoringDraft>();

  protected readonly model = signal<ColoringModel | null>(null);
  protected readonly percent = computed(() => {
    const d = this.draft();
    return d.regionCount ? Math.round((d.filled / d.regionCount) * 100) : 0;
  });

  constructor() {
    effect(() => {
      const d = this.draft();
      void this.cache
        .model(d.slug, d.version)
        .then((m) => this.model.set(m))
        .catch(() => this.model.set(null));
    });
  }
}
