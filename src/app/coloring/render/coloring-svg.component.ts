import type { ElementRef } from '@angular/core';
import { ChangeDetectionStrategy, Component, computed, input, viewChild } from '@angular/core';

import type { ColoringModel } from '../data/coloring.types';
import type { RegionAt } from '../engine/hit-test';
import { detectColoringFeatures } from '../support/feature-detect';

const BLANK = '#ffffff';

/**
 * Draws a validated model with attribute bindings only (never innerHTML): regions in order (later ones on
 * top), then the white highlights and the detail lines, which never take taps.
 */
@Component({
  selector: 'app-coloring-svg',
  template: `
    <svg
      #svg
      class="art"
      xmlns="http://www.w3.org/2000/svg"
      [attr.viewBox]="viewBox()"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      [attr.aria-label]="label()"
    >
      <rect
        [attr.x]="model().viewBox[0]"
        [attr.y]="model().viewBox[1]"
        [attr.width]="model().viewBox[2]"
        [attr.height]="model().viewBox[3]"
        fill="#ffffff"
      />
      <g
        class="regions"
        [attr.stroke]="model().style.stroke"
        [attr.stroke-width]="model().style.regionWidth"
        stroke-linejoin="round"
        stroke-linecap="round"
      >
        @for (region of model().regions; track region.id) {
          <path [attr.d]="region.d" [attr.fill]="fills()[region.id] ?? blank" [attr.data-region]="region.id" />
        }
      </g>
      <g [attr.fill]="model().style.highlight" stroke="none" pointer-events="none">
        @for (d of model().highlights; track $index) {
          <path [attr.d]="d" />
        }
      </g>
      <g
        fill="none"
        [attr.stroke]="model().style.stroke"
        [attr.stroke-width]="model().style.detailWidth"
        stroke-linejoin="round"
        stroke-linecap="round"
        pointer-events="none"
      >
        @for (d of model().details; track $index) {
          <path [attr.d]="d" />
        }
      </g>
      @if (candidatePaths().length) {
        <g class="candidates" fill="none" pointer-events="none" stroke-linejoin="round">
          @for (d of candidatePaths(); track $index) {
            <path class="candidates__glow" [attr.d]="d" />
            <path class="candidates__line" [attr.d]="d" />
          }
        </g>
      }
    </svg>
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      height: 100%;
    }
    .art {
      display: block;
      width: 100%;
      height: 100%;
    }
    .regions path {
      transition: fill 0.12s ease-out;
    }
    .candidates__glow {
      stroke: #ffffff;
      stroke-width: 14;
      opacity: 0.85;
    }
    .candidates__line {
      stroke: #7b3fe4;
      stroke-width: 7;
      stroke-dasharray: 18 12;
      animation: march 0.6s linear infinite;
    }
    @keyframes march {
      to {
        stroke-dashoffset: -30;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .regions path {
        transition: none;
      }
      .candidates__line {
        animation: none;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ColoringSvgComponent {
  readonly model = input.required<ColoringModel>();
  /** regionId → color. Missing = white. */
  readonly fills = input<Readonly<Record<string, string>>>({});
  /** Regions to outline (a tap that was too close to call). */
  readonly candidates = input<readonly string[]>([]);
  readonly label = input('رسمة للتلوين');

  protected readonly blank = BLANK;
  private readonly svg = viewChild.required<ElementRef<SVGSVGElement>>('svg');
  protected readonly viewBox = computed(() => this.model().viewBox.join(' '));
  protected readonly candidatePaths = computed(() => {
    const ids = new Set(this.candidates());
    return this.model()
      .regions.filter((r) => ids.has(r.id))
      .map((r) => r.d);
  });
  private readonly precise = typeof window !== 'undefined' && detectColoringFeatures().pointInFill;

  /** Screen point → template units, and the current screen pixels per template unit. */
  toTemplate(clientX: number, clientY: number): { x: number; y: number; pxPerUnit: number } | null {
    const rect = this.svg().nativeElement.getBoundingClientRect();
    const [vx, vy, vw, vh] = this.model().viewBox;
    if (!rect.width || !rect.height) return null;
    // preserveAspectRatio="xMidYMid meet": uniform scale, centered.
    const k = Math.min(rect.width / vw, rect.height / vh);
    const offsetX = (rect.width - vw * k) / 2;
    const offsetY = (rect.height - vh * k) / 2;
    const x = vx + (clientX - rect.left - offsetX) / k;
    const y = vy + (clientY - rect.top - offsetY) / k;
    if (x < vx || y < vy || x > vx + vw || y > vy + vh) return null;
    return { x, y, pxPerUnit: k };
  }

  /** Topmost region whose *fill* contains the point (lines between regions belong to no one). */
  readonly regionAt: RegionAt = (x, y) => {
    const svg = this.svg().nativeElement;
    const paths = svg.querySelectorAll<SVGPathElement>('.regions path');
    if (this.precise) {
      const point = typeof DOMPoint === 'function' ? new DOMPoint(x, y) : svg.createSVGPoint();
      point.x = x;
      point.y = y;
      for (let i = paths.length - 1; i >= 0; i--) {
        const path = paths[i];
        const box = path.getBBox();
        if (x < box.x || y < box.y || x > box.x + box.width || y > box.y + box.height) continue;
        if (path.isPointInFill(point as DOMPoint)) return path.getAttribute('data-region');
      }
      return null;
    }
    // Older WebViews: ask the browser which element is drawn at the matching screen point.
    const rect = svg.getBoundingClientRect();
    const [vx, vy, vw, vh] = this.model().viewBox;
    const k = Math.min(rect.width / vw, rect.height / vh);
    const sx = rect.left + (rect.width - vw * k) / 2 + (x - vx) * k;
    const sy = rect.top + (rect.height - vh * k) / 2 + (y - vy) * k;
    const hit = document.elementFromPoint(sx, sy);
    return hit instanceof SVGPathElement && svg.contains(hit) ? hit.getAttribute('data-region') : null;
  };
}
