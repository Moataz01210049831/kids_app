import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';

import { APP_ROUTES } from '../../../core/constants/app-brand';
import { ButtonComponent, StateViewComponent, TopBarComponent } from '../../../shared';

/** TODO: challenges list once the screen is designed. */
@Component({
  selector: 'app-challenges',
  imports: [RouterLink, IonContent, ButtonComponent, StateViewComponent, TopBarComponent],
  template: `
    <ion-content [fullscreen]="true" class="kid-content">
      <div class="page">
        <app-top-bar class="top" rays />
        <h1 class="heading">التحديات</h1>
        <section class="card">
          <p class="card__pill">تحدي هذا الأسبوع</p>
          <h2 class="card__title">ارسم عالمك المستقبلي</h2>
          <p class="card__text">كيف تتخيل مدينتك بعد سنوات كثيرة؟ ارسمها وشاركها مع أصدقائك!</p>
          <app-button icon="brush-outline" [routerLink]="createRoute">شارك الآن</app-button>
        </section>
        <app-state-view
          kind="empty"
          icon="trophy-outline"
          title="تحديات جديدة قريبًا"
          message="ترقّب تحديات ممتعة كل أسبوع"
        />
      </div>
    </ion-content>
  `,
  styleUrl: './challenges.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChallengesPage {
  protected readonly createRoute = APP_ROUTES.create;
}
