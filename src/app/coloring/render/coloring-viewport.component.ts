import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';

import { detectColoringFeatures } from '../support/feature-detect';

export const MIN_SCALE = 1;
export const MAX_SCALE = 6;
/** A touch that moves less than this (px) and lifts within TAP_MS is a tap, not a pan. */
const TAP_SLOP = 10;
const TAP_MS = 650;

export interface TapEvent {
  clientX: number;
  clientY: number;
}

interface Pointer {
  x: number;
  y: number;
}

/**
 * Zoom (pinch, wheel, buttons) and pan (one finger once zoomed) around its content, and clean taps:
 * a tap is reported only for a single short touch that did not move, so pinching or panning never
 * colors anything. Pointer Events with a Touch Events fallback for older WebViews.
 */
@Component({
  selector: 'app-coloring-viewport',
  template: `
    <div class="stage" [style.transform]="transform()">
      <ng-content />
    </div>
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      overflow: hidden;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      -webkit-touch-callout: none;
      -webkit-tap-highlight-color: transparent;
    }
    .stage {
      width: 100%;
      height: 100%;
      transform-origin: 0 0;
      will-change: transform;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ColoringViewportComponent {
  readonly tapped = output<TapEvent>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly scale = signal(1);
  private readonly tx = signal(0);
  private readonly ty = signal(0);
  protected readonly transform = computed(() => `translate(${this.tx()}px, ${this.ty()}px) scale(${this.scale()})`);
  readonly zoomed = computed(() => this.scale() > 1.01);

  private readonly pointers = new Map<number, Pointer>();
  private tapStart: (Pointer & { t: number }) | null = null;
  private pinch: { dist: number; mid: Pointer; scale: number; tx: number; ty: number } | null = null;
  private pan: { x: number; y: number; tx: number; ty: number } | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.host.nativeElement;
      const off: (() => void)[] = [];
      const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) => {
        el.addEventListener(type, fn as EventListener, { passive: false });
        off.push(() => el.removeEventListener(type, fn as EventListener));
      };
      if (detectColoringFeatures().pointerEvents) {
        on('pointerdown', (e) => {
          el.setPointerCapture?.(e.pointerId);
          this.down(e.pointerId, e.clientX, e.clientY);
        });
        on('pointermove', (e) => this.move(e.pointerId, e.clientX, e.clientY));
        on('pointerup', (e) => this.up(e.pointerId, e.clientX, e.clientY, true));
        on('pointercancel', (e) => this.up(e.pointerId, e.clientX, e.clientY, false));
      } else {
        const each = (e: TouchEvent, fn: (id: number, x: number, y: number) => void) => {
          e.preventDefault();
          for (const t of Array.from(e.changedTouches)) fn(t.identifier, t.clientX, t.clientY);
        };
        on('touchstart', (e) => each(e, (id, x, y) => this.down(id, x, y)));
        on('touchmove', (e) => each(e, (id, x, y) => this.move(id, x, y)));
        on('touchend', (e) => each(e, (id, x, y) => this.up(id, x, y, true)));
        on('touchcancel', (e) => each(e, (id, x, y) => this.up(id, x, y, false)));
      }
      on('wheel', (e) => {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        this.zoomAt(this.scale() * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX - rect.left, e.clientY - rect.top);
      });
      destroyRef.onDestroy(() => off.forEach((fn) => fn()));
    });
  }

  zoomIn(): void {
    this.zoomAtCenter(this.scale() * 1.5);
  }
  zoomOut(): void {
    this.zoomAtCenter(this.scale() / 1.5);
  }
  resetZoom(): void {
    this.scale.set(1);
    this.tx.set(0);
    this.ty.set(0);
  }

  private zoomAtCenter(scale: number): void {
    const rect = this.host.nativeElement.getBoundingClientRect();
    this.zoomAt(scale, rect.width / 2, rect.height / 2);
  }

  /** Zooms keeping the content point under (mx, my) (container px) in place. */
  private zoomAt(next: number, mx: number, my: number): void {
    const s = clamp(next, MIN_SCALE, MAX_SCALE);
    const px = (mx - this.tx()) / this.scale();
    const py = (my - this.ty()) / this.scale();
    this.scale.set(s);
    this.setPan(mx - s * px, my - s * py);
  }

  private setPan(tx: number, ty: number): void {
    const rect = this.host.nativeElement.getBoundingClientRect();
    const s = this.scale();
    this.tx.set(clamp(tx, rect.width - rect.width * s, 0));
    this.ty.set(clamp(ty, rect.height - rect.height * s, 0));
  }

  private down(id: number, x: number, y: number): void {
    this.pointers.set(id, { x, y });
    if (this.pointers.size === 1) {
      this.tapStart = { x, y, t: Date.now() };
      this.pan = { x, y, tx: this.tx(), ty: this.ty() };
      this.pinch = null;
    } else {
      // A second finger: never a tap; pinch from here.
      this.tapStart = null;
      this.pan = null;
      this.startPinch();
    }
  }

  private move(id: number, x: number, y: number): void {
    if (!this.pointers.has(id)) return;
    this.pointers.set(id, { x, y });
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const rect = this.host.nativeElement.getBoundingClientRect();
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mid = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
      const p = this.pinch;
      const s = clamp((p.scale * dist) / p.dist, MIN_SCALE, MAX_SCALE);
      // Content point under the starting midpoint follows the fingers' midpoint.
      const cx = (p.mid.x - p.tx) / p.scale;
      const cy = (p.mid.y - p.ty) / p.scale;
      this.scale.set(s);
      this.setPan(mid.x - s * cx, mid.y - s * cy);
      return;
    }
    if (this.tapStart && Math.hypot(x - this.tapStart.x, y - this.tapStart.y) > TAP_SLOP) this.tapStart = null;
    if (this.pan && !this.tapStart && this.zoomed()) {
      this.setPan(this.pan.tx + (x - this.pan.x), this.pan.ty + (y - this.pan.y));
    }
  }

  private up(id: number, x: number, y: number, completed: boolean): void {
    if (!this.pointers.has(id)) return;
    const tap = this.tapStart;
    this.pointers.delete(id);
    if (completed && tap && this.pointers.size === 0 && Date.now() - tap.t <= TAP_MS) {
      if (Math.hypot(x - tap.x, y - tap.y) <= TAP_SLOP) this.tapped.emit({ clientX: tap.x, clientY: tap.y });
    }
    if (this.pointers.size === 1) {
      // Pinch ended with one finger still down: continue as a pan, never as a tap.
      const [rest] = [...this.pointers.values()];
      this.pinch = null;
      this.tapStart = null;
      this.pan = { x: rest.x, y: rest.y, tx: this.tx(), ty: this.ty() };
    } else if (this.pointers.size === 0) {
      this.tapStart = null;
      this.pinch = null;
      this.pan = null;
    }
  }

  private startPinch(): void {
    const [a, b] = [...this.pointers.values()];
    const rect = this.host.nativeElement.getBoundingClientRect();
    this.pinch = {
      dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      mid: { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top },
      scale: this.scale(),
      tx: this.tx(),
      ty: this.ty(),
    };
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
