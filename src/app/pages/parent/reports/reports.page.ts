import { ChangeDetectionStrategy, Component, computed, inject, resource } from '@angular/core';
import { IonContent } from '@ionic/angular';

import { APP_ROUTES } from '../../../core/constants/app-brand';
import { ParentReviewService } from '../../../core/services/parent-review.service';
import { ChildProfileCardComponent, PageHeaderComponent, StatCardComponent, StateViewComponent } from '../../../shared';

/** Children's activity. TODO: weekly/monthly charts once the reports API and design exist. */
@Component({
  selector: 'app-reports',
  imports: [IonContent, ChildProfileCardComponent, PageHeaderComponent, StatCardComponent, StateViewComponent],
  templateUrl: './reports.page.html',
  styleUrl: './reports.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReportsPage {
  private readonly review = inject(ParentReviewService);

  protected readonly dashboardRoute = APP_ROUTES.parentDashboard;
  protected readonly loader = resource({ loader: () => this.review.load() });
  protected readonly summaries = this.review.childSummaries;
  protected readonly stats = this.review.stats;
  /** Largest value, to scale the bars. */
  protected readonly max = computed(() =>
    Math.max(1, ...this.summaries().map((s) => Math.max(s.published + s.pending, s.reactions))),
  );

  protected percent(value: number): number {
    return Math.round((value / this.max()) * 100);
  }
}
