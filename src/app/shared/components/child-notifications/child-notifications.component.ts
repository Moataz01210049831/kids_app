import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, ModalController } from '@ionic/angular';

import { artworkRoute } from '../../../core/constants/app-brand';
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
          <span class="item__icon" [class.item__icon--no]="n.kind === 'artwork-rejected'" aria-hidden="true">
            <ion-icon [name]="n.kind === 'artwork-approved' ? 'checkmark-circle' : 'chatbubbles-outline'" />
          </span>
          <span class="item__text">
            @if (n.kind === 'artwork-approved') {
              <strong>رائع! 🎉</strong> وافق ولي أمرك على «{{ n.artworkTitle }}»، وستظهر للجميع بعد مراجعة المحتوى.
            } @else {
              <strong>رسالة من ولي أمرك:</strong> لم تُنشر «{{ n.artworkTitle }}». {{ n.reason }}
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

  protected link(id: string): string {
    return artworkRoute(id);
  }

  protected close(): void {
    void this.modalCtrl.dismiss();
  }
}
