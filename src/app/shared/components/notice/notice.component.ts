import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IonIcon } from '@ionic/angular';

import { RaysComponent } from '../rays/rays.component';

/** Soft yellow banner with a shield, e.g. "ستنتظر رسمتك موافقة ولي الأمر قبل نشرها". */
@Component({
  selector: 'app-notice',
  imports: [IonIcon, RaysComponent],
  template: `
    <ion-icon class="notice__icon" [name]="icon()" aria-hidden="true" />
    <p class="notice__text"><ng-content /></p>
    <app-rays class="notice__rays" side="left" />
  `,
  styleUrl: './notice.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'note' },
})
export class NoticeComponent {
  readonly icon = input('shield-checkmark-outline');
}
