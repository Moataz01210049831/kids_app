import { ChangeDetectionStrategy, Component, computed, inject, resource } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';

import { APP_ROUTES } from '../../../core/constants/app-brand';
import { ParentReviewService } from '../../../core/services/parent-review.service';
import {
  ApprovalCardComponent,
  ButtonComponent,
  ChildProfileCardComponent,
  ParentModeService,
  ReviewActionsService,
  StatCardComponent,
  StateViewComponent,
  TopBarComponent,
} from '../../../shared';

/** How many artworks waiting for approval the dashboard previews. */
const PREVIEW_COUNT = 3;

@Component({
  selector: 'app-parent-dashboard',
  imports: [
    RouterLink,
    IonContent,
    IonIcon,
    ApprovalCardComponent,
    ButtonComponent,
    ChildProfileCardComponent,
    StatCardComponent,
    StateViewComponent,
    TopBarComponent,
  ],
  templateUrl: './dashboard.page.html',
  styleUrl: './dashboard.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ParentDashboardPage {
  private readonly review = inject(ParentReviewService);
  private readonly nav = inject(NavController);
  protected readonly actions = inject(ReviewActionsService);
  protected readonly parentMode = inject(ParentModeService);

  protected readonly routes = APP_ROUTES;
  protected readonly loader = resource({ loader: () => this.review.load('pending') });

  protected readonly summaries = this.review.childSummaries;
  protected readonly stats = this.review.stats;
  protected readonly preview = computed(() =>
    this.review
      .ownArtworks()
      .filter((a) => a.publication?.state === 'pending')
      .slice(0, PREVIEW_COUNT),
  );

  ionViewWillEnter(): void {
    if (!this.loader.isLoading()) this.loader.reload();
  }

  protected readonly menu = [
    { label: 'تقرير نشاط الأطفال', icon: 'bar-chart-outline', link: APP_ROUTES.reports },
    { label: 'إعدادات الأمان والخصوصية', icon: 'shield-checkmark-outline', link: APP_ROUTES.parentSettings },
    { label: 'إعدادات الحساب', icon: 'settings-outline', link: APP_ROUTES.parentSettings },
  ] as const;

  protected addChild(): void {
    void this.nav.navigateForward(APP_ROUTES.newChild, { queryParams: { from: 'parent' } });
  }

  protected openApprovals(): void {
    void this.nav.navigateForward(APP_ROUTES.approvals);
  }
}
