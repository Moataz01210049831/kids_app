import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';

export const PALETTE: readonly { color: string; name: string }[] = [
  { color: '#e53935', name: 'أحمر' },
  { color: '#ff7043', name: 'برتقالي' },
  { color: '#ffa726', name: 'برتقالي فاتح' },
  { color: '#ffd54f', name: 'أصفر' },
  { color: '#fff176', name: 'أصفر فاتح' },
  { color: '#c0ca33', name: 'ليموني' },
  { color: '#66bb6a', name: 'أخضر' },
  { color: '#2e7d32', name: 'أخضر غامق' },
  { color: '#26c6da', name: 'تركواز' },
  { color: '#81d4fa', name: 'سماوي' },
  { color: '#42a5f5', name: 'أزرق' },
  { color: '#3949ab', name: 'كحلي' },
  { color: '#7e57c2', name: 'بنفسجي' },
  { color: '#ab47bc', name: 'موف' },
  { color: '#ec407a', name: 'وردي' },
  { color: '#f8bbd0', name: 'وردي فاتح' },
  { color: '#ffccbc', name: 'خوخي' },
  { color: '#d7a07a', name: 'بيج' },
  { color: '#8d6e63', name: 'بني' },
  { color: '#5d4037', name: 'بني غامق' },
  { color: '#bdbdbd', name: 'رمادي' },
  { color: '#616161', name: 'رمادي غامق' },
  { color: '#212121', name: 'أسود' },
  { color: '#ffffff', name: 'أبيض' },
];

/** `null` = the eraser (back to white, the region counts as not colored). */
export type PaletteChoice = string | null;

/** Big round swatches (≥ 44 px): recent colors, the palette, a custom color and the eraser. */
@Component({
  selector: 'app-color-palette',
  imports: [IonIcon],
  template: `
    @if (recent().length) {
      <div class="row row--recent" role="group" aria-label="آخر الألوان">
        <span class="row__label">آخر الألوان</span>
        @for (color of recent(); track color) {
          <button
            type="button"
            class="swatch swatch--small"
            [class.swatch--selected]="selected() === color"
            [style.--swatch]="color"
            [attr.aria-label]="'لون ' + color"
            [attr.aria-pressed]="selected() === color"
            (click)="picked.emit(color)"
          ></button>
        }
      </div>
    }
    <div class="grid" role="group" aria-label="الألوان">
      <button
        type="button"
        class="swatch swatch--tool"
        [class.swatch--selected]="selected() === null"
        aria-label="الممحاة"
        [attr.aria-pressed]="selected() === null"
        (click)="picked.emit(null)"
      >
        <ion-icon name="backspace-outline" aria-hidden="true" />
      </button>
      @for (swatch of palette; track swatch.color) {
        <button
          type="button"
          class="swatch"
          [class.swatch--selected]="selected() === swatch.color"
          [class.swatch--light]="swatch.color === '#ffffff' || swatch.color === '#fff176'"
          [style.--swatch]="swatch.color"
          [attr.aria-label]="swatch.name"
          [attr.aria-pressed]="selected() === swatch.color"
          (click)="picked.emit(swatch.color)"
        ></button>
      }
      <button
        type="button"
        class="swatch swatch--tool swatch--custom"
        [class.swatch--selected]="customOpen()"
        aria-label="لون من اختيارك"
        [attr.aria-expanded]="customOpen()"
        aria-controls="custom-color"
        (click)="customOpen.set(!customOpen())"
      >
        <ion-icon name="color-palette-outline" aria-hidden="true" />
      </button>
    </div>
    <!-- In-app picker: the native color input opens a browser popup that can leave the screen. -->
    @if (customOpen()) {
      <div id="custom-color" class="custom" role="group" aria-label="لون من اختيارك">
        <span class="custom__preview" [style.background]="customColor()" aria-hidden="true"></span>
        <div class="custom__sliders">
          <input
            class="custom__range custom__range--hue"
            type="range"
            min="0"
            max="359"
            [value]="hue()"
            aria-label="اللون"
            (input)="hue.set(+$any($event.target).value)"
          />
          <input
            class="custom__range"
            type="range"
            min="20"
            max="85"
            [value]="light()"
            [style.--hue]="hue()"
            aria-label="فاتح أو غامق"
            (input)="light.set(+$any($event.target).value)"
          />
        </div>
        <button type="button" class="custom__use" (click)="useCustom()">استخدم اللون</button>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 8px;
      overflow-x: auto;
      scrollbar-width: none;
    }
    .row__label {
      flex: none;
      color: #6e6790;
      font-size: 13px;
      font-weight: 700;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(44px, 1fr));
      gap: 8px;
    }
    .swatch {
      position: relative;
      width: 100%;
      aspect-ratio: 1;
      min-width: 44px;
      min-height: 44px;
      margin: 0;
      padding: 0;
      border: 3px solid #fff;
      border-radius: 50%;
      background: var(--swatch, #fff);
      box-shadow:
        0 0 0 1.5px #e3ddf2,
        0 3px 8px rgba(42, 10, 110, 0.12);
      cursor: pointer;
      transition: transform 0.12s;
    }
    .swatch--small {
      flex: none;
      width: 36px;
      min-width: 36px;
      min-height: 36px;
    }
    .swatch--light {
      box-shadow:
        0 0 0 1.5px #cfc6e8,
        0 3px 8px rgba(42, 10, 110, 0.12);
    }
    .swatch--selected {
      transform: scale(1.08);
      box-shadow:
        0 0 0 3px #7b3fe4,
        0 4px 12px rgba(123, 63, 228, 0.35);
    }
    .swatch--tool {
      display: grid;
      place-items: center;
      background: #f5effd;
      color: #6a22c2;
      font-size: 22px;
    }
    .swatch--custom {
      overflow: hidden;
      background: conic-gradient(#e53935, #ffd54f, #66bb6a, #42a5f5, #ab47bc, #e53935);
      color: #fff;
    }
    .custom {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-top: 10px;
      padding: 10px;
      border-radius: 16px;
      background: #f5effd;
    }
    .custom__preview {
      flex: none;
      width: 44px;
      height: 44px;
      border: 3px solid #fff;
      border-radius: 50%;
      box-shadow: 0 0 0 1.5px #e3ddf2;
    }
    .custom__sliders {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    .custom__range {
      width: 100%;
      height: 22px;
      margin: 0;
      border-radius: 999px;
      background: linear-gradient(
        to right,
        hsl(var(--hue, 0) 75% 20%),
        hsl(var(--hue, 0) 75% 52%),
        hsl(var(--hue, 0) 75% 85%)
      );
      appearance: none;
      direction: ltr;
    }
    .custom__range--hue {
      background: linear-gradient(
        to right,
        hsl(0 75% 52%),
        hsl(60 75% 52%),
        hsl(120 75% 52%),
        hsl(180 75% 52%),
        hsl(240 75% 52%),
        hsl(300 75% 52%),
        hsl(359 75% 52%)
      );
    }
    .custom__range::-webkit-slider-thumb {
      width: 28px;
      height: 28px;
      border: 3px solid #fff;
      border-radius: 50%;
      background: #6a22c2;
      box-shadow: 0 2px 6px rgba(42, 10, 110, 0.3);
      appearance: none;
    }
    .custom__range::-moz-range-thumb {
      width: 22px;
      height: 22px;
      border: 3px solid #fff;
      border-radius: 50%;
      background: #6a22c2;
    }
    .custom__use {
      flex: none;
      min-height: 44px;
      padding: 0 12px;
      border: 0;
      border-radius: 999px;
      background: #7b3fe4;
      color: #fff;
      font: inherit;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
    }
    .swatch:active {
      transform: scale(0.94);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ColorPaletteComponent {
  readonly selected = input.required<PaletteChoice>();
  readonly recent = input<readonly string[]>([]);
  readonly picked = output<PaletteChoice>();
  protected readonly palette = PALETTE;

  protected readonly customOpen = signal(false);
  protected readonly hue = signal(265);
  protected readonly light = signal(52);
  protected readonly customColor = computed(() => hslToHex(this.hue(), 75, this.light()));

  protected useCustom(): void {
    this.picked.emit(this.customColor());
    this.customOpen.set(false);
  }
}

/** HSL (degrees, percents) → #rrggbb. */
export function hslToHex(h: number, s: number, l: number): string {
  const sat = s / 100;
  const light = l / 100;
  const a = sat * Math.min(light, 1 - light);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const value = light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}
