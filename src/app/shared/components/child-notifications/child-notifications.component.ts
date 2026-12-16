import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, ModalController } from '@ionic/angular';

import { artworkRoute } from '../../../core/constants/app-brand';
import { rejectionReasonById } from '../../../core/constants/catalog';
import type { RejectionReasonId } from '../../../core/models';
import { NotificationsStore } from '../../../core/state/notifications.store';
import { TimeAgoPipe } from '../../pipes/time-ago.pipe';
import { StateViewComponent } from '../state-view/state-view.component';

/** The child's messages (bottom sheet opened from the bell). */
@Component({
  selector: 'app-child-notifications',
  imports: [RouterLink, IonContent, IonIcon, StateViewComponent, TimeAgoPipe],
  template: `
    <ion-content class="sheet">
      <h2 class="sheet__title">الإشعارات</h2>
      @for (n of notifications.forActiveChild(); track n.id) {
        <a class="item" [class.item--unread]="!n.read" [routerLink]="link(n.artworkId)" (click)="close()">
          <span class="item__icon" [class.item__icon--no]="n.kind !== 'artwork-published'" aria-hidden="true">
            <ion-icon [name]="n.kind === 'artwork-published' ? 'checkmark-circle' : 'chatbubbles-outline'" />
          </span>
          <span class="item__text">
            @switch (n.kind) {
              @case ('artwork-published') {
                <strong>رائع! 🎉</strong> وافق ولي أمرك على «{{ n.artworkTitle }}»، وهي الآن في الاستكشاف.
              }
              @case ('artwork-rejected') {
                <strong>رسالة من ولي أمرك:</strong> لم تُنشر «{{ n.artworkTitle }}».
                @if (n.reason) {
                  {{ reasonText(n.reason) }}
                }
              }
              @case ('artwork-unpublished') {
                أوقف ولي أمرك نشر «{{ n.artworkTitle }}»، وهي الآن في معرضك فقط.
              }
              @default {
                أُزيلت «{{ n.artworkTitle }}» من الاستكشاف حفاظًا على أمان الجميع.
              }
            }
            <small>{{ n.createdAt | timeAgo }}</small>
          </span>
        </a>
      } @empty {
        <app-state-view kind="empty" icon="notifications-outline" title="لا توجد إشعارات" />
      }
    </ion-content>
  `,
  styleUrl: './child-notifications.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChildNotificationsComponent {
  protected readonly notifications = inject(NotificationsStore);
  private readonly modalCtrl = inject(ModalController);

  protected reasonText(id: RejectionReasonId): string {
    return rejectionReasonById(id).forChild;
  }

  protected link(id: string): string {
    return artworkRoute(id);
  }

  protected close(): void {
    void this.modalCtrl.dismiss();
  }
}
