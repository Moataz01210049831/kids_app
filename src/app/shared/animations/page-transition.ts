import type { Animation, AnimationBuilder } from '@ionic/angular';
import { createAnimation } from '@ionic/angular';

export type PageDirection = 'forward' | 'back';

/** What Ionic passes to a navigation AnimationBuilder (only the fields used here). */
interface PageTransitionOptions {
  enteringEl: HTMLElement;
  leavingEl?: HTMLElement;
  direction?: string;
}

export const PAGE_TRANSITION_MS = 240;
/** Small on purpose: a hint of direction, not a full slide. */
const SHIFT_PX = 18;

const prefersReducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const isRtl = (el: HTMLElement): boolean => (el.closest('[dir]')?.getAttribute('dir') ?? document.dir) === 'rtl';

/**
 * Fade + subtle slide between pages of a nav shell.
 * `resolveDirection` gets Ionic's guess and may override it (e.g. from the tab order).
 * Forward content comes in from the reading end: from the left in RTL, from the right in LTR.
 * With reduced motion it is an instant swap.
 */
export function pageTransition(resolveDirection: (ionicDirection: PageDirection) => PageDirection): AnimationBuilder {
  return (_baseEl: unknown, opts?: PageTransitionOptions): Animation => {
    const { enteringEl, leavingEl } = opts as PageTransitionOptions;
    const direction = resolveDirection(opts?.direction === 'back' ? 'back' : 'forward');
    const reduce = prefersReducedMotion();
    const towardsEnd = isRtl(enteringEl) ? -1 : 1;
    const from = (direction === 'forward' ? towardsEnd : -towardsEnd) * (reduce ? 0 : SHIFT_PX);

    const entering = createAnimation()
      .addElement(enteringEl)
      .beforeRemoveClass('ion-page-invisible')
      .fromTo('opacity', '0', '1')
      .fromTo('transform', `translateX(${from}px)`, 'translateX(0)');

    const root = createAnimation()
      .duration(reduce ? 0 : PAGE_TRANSITION_MS)
      .easing('cubic-bezier(0.2, 0, 0, 1)')
      .addAnimation(entering);

    if (leavingEl) {
      root.addAnimation(
        createAnimation()
          .addElement(leavingEl)
          .fromTo('opacity', '1', '0')
          .fromTo('transform', 'translateX(0)', `translateX(${-from / 2}px)`),
      );
    }
    return root;
  };
}
