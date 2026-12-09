import { ChangeDetectionStrategy, Component, booleanAttribute, inject, input } from '@angular/core';
import { IonIcon, IonRouterOutlet, NavController } from '@ionic/angular';

/**
 * Back arrow used at the top of inner screens.
 * `boxed` adds the soft white tile (sign-up screen); plain otherwise (child profile).
 * Goes back in history when possible, otherwise to `defaultHref`.
 */
@Component({
  selector: 'app-back-button',
  imports: [IonIcon],
  template: `
    <button type="button" class="back" [class.back--boxed]="boxed()" aria-label="رجوع" (click)="goBack()">
      <ion-icon name="arrow-back" [flipRtl]="false" aria-hidden="true" />
    </button>
  `,
  styles: `
    :host {
      display: inline-block;
    }
    .back {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      padding: 0;
      border: 0;
      border-radius: 14px;
      background: transparent;
      color: var(--app-brand-purple);
      font-size: 30px;
      cursor: pointer;
    }
    .back--boxed {
      width: 52px;
      height: 52px;
      border-radius: 16px;
      background: rgba(255, 255, 255, 0.7);
      box-shadow: 0 4px 14px rgba(106, 34, 194, 0.12);
      font-size: 28px;
    }
    .back:active {
      transform: scale(0.94);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BackButtonComponent {
  readonly boxed = input(false, { transform: booleanAttribute });
  readonly defaultHref = input('/start');

  private readonly nav = inject(NavController);
  private readonly outlet = inject(IonRouterOutlet, { optional: true });

  protected goBack(): void {
    if (this.outlet?.canGoBack()) {
      this.nav.back();
    } else {
      this.nav.navigateBack(this.defaultHref());
    }
  }
}
