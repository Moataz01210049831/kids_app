import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

const R = 18;
const C = 2 * Math.PI * R;

/** How much is colored (no score, no pressure to reach 100%). */
@Component({
  selector: 'app-progress-ring',
  template: `
    <svg viewBox="0 0 44 44" aria-hidden="true">
      <circle cx="22" cy="22" [attr.r]="r" class="track" />
      <circle
        cx="22"
        cy="22"
        [attr.r]="r"
        class="bar"
        [attr.stroke-dasharray]="c"
        [attr.stroke-dashoffset]="offset()"
      />
    </svg>
    <span class="label">{{ label() }}</span>
  `,
  styles: `
    :host {
      position: relative;
      display: inline-grid;
      place-items: center;
      width: 44px;
      height: 44px;
    }
    svg {
      position: absolute;
      inset: 0;
      transform: rotate(-90deg);
    }
    circle {
      fill: none;
      stroke-width: 5;
    }
    .track {
      stroke: #ece3fd;
    }
    .bar {
      stroke: #7b3fe4;
      stroke-linecap: round;
      transition: stroke-dashoffset 0.3s;
    }
    .label {
      color: #2a0a6e;
      font-size: 11px;
      font-weight: 800;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'img', '[attr.aria-label]': '"تم تلوين " + label()' },
})
export class ProgressRingComponent {
  /** 0..1 */
  readonly value = input.required<number>();
  protected readonly r = R;
  protected readonly c = C;
  protected readonly offset = computed(() => C * (1 - Math.min(Math.max(this.value(), 0), 1)));
  protected readonly label = computed(() => `${Math.round(this.value() * 100)}%`);
}
