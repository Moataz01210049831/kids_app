import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { IonContent, IonIcon, IonLabel, IonSegment, IonSegmentButton } from '@ionic/angular';

import { APP_ROUTES } from '../../../core/constants/app-brand';
import type { ReviewFilter } from '../../../core/models';
import { ParentReviewService } from '../../../core/services/parent-review.service';
import { ApprovalCardComponent, PageHeaderComponent, ReviewActionsService, StateViewComponent } from '../../../shared';

const EMPTY: Record<ReviewFilter, { title: string; message: string; icon: string }> = {
  pending: {
    title: 'لا توجد إبداعات بانتظار موافقتك',
    message: 'ستظهر هنا رسومات أطفالك الجديدة قبل نشرها.',
    icon: 'checkmark-done-outline',
  },
  approved: {
    title: 'لا توجد إبداعات معتمدة بعد',
    message: 'الرسومات التي توافق عليها تظهر هنا.',
    icon: 'images-outline',
  },
  rejected: {
    title: 'لا توجد إبداعات مرفوضة',
    message: 'الرسومات التي ترفضها تظهر هنا مع السبب.',
    icon: 'close-circle',
  },
};

@Component({
  selector: 'app-approvals',
  imports: [
    IonContent,
    IonIcon,
    IonLabel,
    IonSegment,
    IonSegmentButton,
    ApprovalCardComponent,
    PageHeaderComponent,
    StateViewComponent,
  ],
  templateUrl: './approvals.page.html',
  styleUrl: './approvals.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ApprovalsPage {
  private readonly review = inject(ParentReviewService);
  protected readonly actions = inject(ReviewActionsService);

  protected readonly dashboardRoute = APP_ROUTES.parentDashboard;
  protected readonly loader = resource({ loader: () => this.review.load() });

  protected readonly filter = signal<ReviewFilter>('pending');
  protected readonly items = computed(() => this.review.byFilter(this.filter()));
  protected readonly empty = computed(() => EMPTY[this.filter()]);
  protected readonly tabs = computed(() => [
    { id: 'pending' as const, label: `بانتظار (${this.review.pending().length})`, icon: 'time-outline' },
    { id: 'approved' as const, label: 'المعتمدة', icon: 'checkmark-circle' },
    { id: 'rejected' as const, label: 'المرفوضة', icon: 'close-circle' },
  ]);

  protected onFilter(value: unknown): void {
    if (value === 'pending' || value === 'approved' || value === 'rejected') this.filter.set(value);
  }
}
