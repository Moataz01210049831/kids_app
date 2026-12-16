import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatCheckbox } from '@angular/material/checkbox';
import { IonIcon, ModalController } from '@ionic/angular';

import { PUBLICATION_NOTICE } from '../../core/constants/catalog';
import { ButtonComponent } from '../components/button/button.component';

/**
 * The privacy check before an artwork is shared in Explore. Approving is only possible after the
 * parent ticks that the image, title and description hold no personal information. Dismisses with
 * role "confirm".
 */
@Component({
  selector: 'app-approve-dialog',
  imports: [MatCheckbox, IonIcon, ButtonComponent],
  template: `
    <div class="dialog">
      <span class="dialog__icon" aria-hidden="true"><ion-icon name="shield-checkmark-outline" /></span>
      <h2 class="dialog__title">{{ notice.title }}</h2>
      <p class="dialog__text">نشر «{{ artworkTitle }}» لـ {{ childName }}. {{ notice.intro }}</p>
      <ul class="notice-list">
        @for (item of notice.items; track item) {
          <li><ion-icon name="close-circle" aria-hidden="true" /> {{ item }}</li>
        }
      </ul>
      <p class="dialog__text dialog__text--small">{{ notice.revocation }}</p>

      <mat-checkbox class="notice-check" [checked]="acknowledged()" (change)="acknowledged.set($event.checked)">
        {{ notice.checkbox }}
      </mat-checkbox>

      <div class="dialog__actions">
        <app-button icon="checkmark" [disabled]="!acknowledged()" (pressed)="confirm()">موافقة ونشر</app-button>
        <app-button variant="ghost" (pressed)="cancel()">إلغاء</app-button>
      </div>
    </div>
  `,
  styleUrl: './dialog.scss',
  styles: `
    .notice-list {
      margin: 0 0 10px;
      padding: 0;
      list-style: none;
      display: grid;
      gap: 6px;
      font-size: 14px;
      font-weight: 700;
    }
    .notice-list li {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .notice-list ion-icon {
      color: var(--ion-color-danger);
      flex: none;
    }
    .dialog__text--small {
      font-size: 12.5px;
    }
    .notice-check {
      display: block;
      margin: 6px 0 12px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ApproveDialogComponent {
  // Modal props: Ionic assigns componentProps directly (not via setInput), so these are plain fields.
  artworkTitle = '';
  childName = '';

  private readonly modalCtrl = inject(ModalController);
  protected readonly notice = PUBLICATION_NOTICE;
  protected readonly acknowledged = signal(false);

  protected confirm(): void {
    if (!this.acknowledged()) return;
    void this.modalCtrl.dismiss({ noticeVersion: this.notice.version }, 'confirm');
  }

  protected cancel(): void {
    void this.modalCtrl.dismiss(null, 'cancel');
  }
}
