import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * The three short yellow "shine" strokes drawn beside titles and the avatar.
 * `side` is the visual side of the thing they shine from: rays on the right of a title
 * point right, rays on its left point left. Size follows `font-size` (1em wide).
 */
@Component({
  selector: 'app-rays',
  template: `
    <svg viewBox="0 0 40 44" aria-hidden="true" focusable="false">
      <g fill="none" stroke="#ffc83d" stroke-width="5.5" stroke-linecap="round">
        <line x1="8" y1="12" x2="22" y2="4" />
        <line x1="10" y1="22" x2="30" y2="22" />
        <line x1="8" y1="32" x2="22" y2="40" />
      </g>
    </svg>
  `,
  styles: `
    :host {
      display: inline-block;
      width: 1em;
      line-height: 0;
    }
    :host(.left) svg {
      transform: scaleX(-1);
    }
    svg {
      width: 100%;
      height: auto;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.left]': 'side() === "left"' },
})
export class RaysComponent {
  readonly side = input<'left' | 'right'>('right');
}
