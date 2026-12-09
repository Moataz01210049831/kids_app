import { ChangeDetectionStrategy, Component } from '@angular/core';
import { IonRouterOutlet } from '@ionic/angular';

import { BottomNavComponent } from '../../../shared';

/** Child area: the screens stack in their own outlet above the shared bottom navigation. */
@Component({
  selector: 'app-kids-shell',
  imports: [IonRouterOutlet, BottomNavComponent],
  template: `
    <ion-router-outlet class="shell__outlet" />
    <app-bottom-nav class="shell__nav" />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      background: #f8f5fd;
    }
    .shell__outlet {
      position: relative;
      flex: 1;
    }
    .shell__nav {
      position: relative;
      z-index: 10;
      margin-top: -16px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KidsShellPage {}
