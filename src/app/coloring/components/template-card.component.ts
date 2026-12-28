import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';

import { CATEGORY_LABELS, DIFFICULTY_LABELS, type ColoringTemplateSummary } from '../data/coloring.types';
import { ColoringCacheService } from '../state/coloring-cache.service';

/** A library card: preview (from the server, cached on the device), title, difficulty, offline badge. */
@Component({
  selector: 'app-template-card',
  imports: [IonIcon],
  template: `
    <button type="button" class="card" [attr.aria-label]="template().titleAr" (click)="opened.emit(template())">
      <span class="card__media">
        @if (previewUrl(); as url) {
          <img [src]="url" alt="" loading="lazy" decoding="async" />
        } @else {
          <span class="card__placeholder" aria-hidden="true">{{ emoji() }}</span>
        }
        @if (offline()) {
          <span class="card__badge" title="متاح بدون إنترنت">
            <ion-icon name="cloud-done-outline" aria-hidden="true" />
            <span class="sr-only">متاح بدون إنترنت</span>
          </span>
        }
        @if (hasDraft()) {
          <span class="card__draft">مسودة</span>
        }
      </span>
      <span class="card__title">{{ template().titleAr }}</span>
      <span class="card__meta" [attr.data-level]="template().difficulty">{{ difficulty() }}</span>
    </button>
  `,
  styles: `
    :host {
      display: block;
    }
    .card {
      display: flex;
      flex-direction: column;
      width: 100%;
      margin: 0;
      padding: 8px 8px 10px;
      border: 1px solid #e7e1f5;
      border-radius: 22px;
      background: #fff;
      color: inherit;
      font: inherit;
      text-align: start;
      box-shadow: 0 6px 20px rgba(42, 31, 77, 0.08);
      cursor: pointer;
      transition: transform 0.12s;
    }
    .card:active {
      transform: scale(0.97);
    }
    .card__media {
      position: relative;
      display: grid;
      place-items: center;
      aspect-ratio: 4 / 5;
      overflow: hidden;
      border-radius: 16px;
      background: #f5effd;
    }
    .card__media img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .card__placeholder {
      font-size: 46px;
    }
    .card__badge {
      position: absolute;
      inset-block-start: 6px;
      inset-inline-start: 6px;
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.95);
      color: #2eb84b;
      font-size: 17px;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.12);
    }
    .card__draft {
      position: absolute;
      inset-block-start: 6px;
      inset-inline-end: 6px;
      padding: 2px 10px;
      border-radius: 999px;
      background: #7b3fe4;
      color: #fff;
      font-size: 12px;
      font-weight: 800;
    }
    .card__title {
      margin-top: 8px;
      overflow: hidden;
      color: #2a0a6e;
      font-size: 15px;
      font-weight: 800;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .card__meta {
      align-self: flex-start;
      margin-top: 4px;
      padding: 1px 10px;
      border-radius: 999px;
      background: #e8f7ec;
      color: #1f7a35;
      font-size: 12px;
      font-weight: 800;
    }
    .card__meta[data-level='medium'] {
      background: #fff4dc;
      color: #8a5a00;
    }
    .card__meta[data-level='advanced'] {
      background: #fde7ee;
      color: #a3173e;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TemplateCardComponent {
  private readonly cache = inject(ColoringCacheService);
  readonly template = input.required<ColoringTemplateSummary>();
  readonly offline = input(false);
  readonly hasDraft = input(false);
  readonly opened = output<ColoringTemplateSummary>();

  protected readonly previewUrl = signal<string | null>(null);
  protected readonly emoji = computed(() => CATEGORY_LABELS[this.template().category].emoji);
  protected readonly difficulty = computed(() => DIFFICULTY_LABELS[this.template().difficulty]);

  constructor() {
    effect(() => {
      const t = this.template();
      this.previewUrl.set(null);
      if (!t.hasPreview) return;
      void this.cache.previewUrl(t.id, t.version).then((url) => {
        if (this.template() === t) this.previewUrl.set(url);
      });
    });
  }
}
