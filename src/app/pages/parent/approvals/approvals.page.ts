import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { IonContent, IonLabel, IonSegment, IonSegmentButton, ToastController } from '@ionic/angular';

import { artworkErrorMessage } from '../../../core/artworks/artwork-error-messages';
import { APP_ROUTES } from '../../../core/constants/app-brand';
import { ParentReviewService, type ReviewTab } from '../../../core/services/parent-review.service';
import {
  ApprovalCardComponent,
  ButtonComponent,
  PageHeaderComponent,
  ReviewActionsService,
  StateViewComponent,
} from '../../../shared';

const MB = 1024 * 1024;

const TABS: readonly { id: ReviewTab; label: string }[] = [
  { id: 'pending', label: 'بانتظار موافقتك' },
  { id: 'published', label: 'المنشورة' },
  { id: 'all', label: 'الكل' },
];

/**
 * "رسومات أطفالي": the children's artworks by sharing state. Approving publishes at once (after the
 * privacy check), not approving sends a predefined reason, published artworks can be taken down.
 */
@Component({
  selector: 'app-approvals',
  imports: [
    IonContent,
    IonLabel,
    IonSegment,
    IonSegmentButton,
    ApprovalCardComponent,
    ButtonComponent,
    PageHeaderComponent,
    StateViewComponent,
  ],
  templateUrl: './approvals.page.html',
  styleUrl: './approvals.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ApprovalsPage {
  private readonly review = inject(ParentReviewService);
  private readonly toasts = inject(ToastController);
  protected readonly actions = inject(ReviewActionsService);

  protected readonly tabs = TABS;
  protected readonly dashboardRoute = APP_ROUTES.parentDashboard;
  protected readonly tab = signal<ReviewTab>('pending');
  protected readonly loader = resource({ params: () => this.tab(), loader: ({ params }) => this.review.load(params) });

  protected readonly items = this.review.ownArtworks;
  protected readonly hasMore = this.review.hasMore;
  protected readonly pendingCount = computed(() => this.review.stats().pending);
  protected readonly loadingMore = signal(false);
  protected readonly usage = computed(() => {
    const usage = this.review.usage();
    if (!usage) return null;
    const used =
      usage.usedBytes < MB ? `${Math.ceil(usage.usedBytes / 1024)} ك.ب` : `${(usage.usedBytes / MB).toFixed(1)} م.ب`;
    return { used, limit: Math.round(usage.limitBytes / MB) };
  });
  protected readonly emptyText = computed(() => {
    switch (this.tab()) {
      case 'pending':
        return { title: 'لا توجد طلبات نشر', message: 'عندما يطلب طفلك نشر رسمة تظهر هنا لتراجعها.' };
      case 'published':
        return { title: 'لا توجد رسومات منشورة', message: 'الرسومات التي توافق عليها تظهر هنا.' };
      default:
        return { title: 'لا توجد رسومات بعد', message: 'تظهر هنا رسومات أطفالك بعد أن يحفظوها.' };
    }
  });

  ionViewWillEnter(): void {
    if (!this.loader.isLoading()) this.loader.reload();
  }

  protected onTabChange(value: unknown): void {
    if (TABS.some((t) => t.id === value)) this.tab.set(value as ReviewTab);
  }

  protected async loadMore(): Promise<void> {
    if (this.loadingMore()) return;
    this.loadingMore.set(true);
    try {
      await this.review.loadMore();
    } catch (error) {
      const toast = await this.toasts.create({
        message: artworkErrorMessage(error),
        color: 'danger',
        duration: 2500,
        position: 'top',
      });
      await toast.present();
    } finally {
      this.loadingMore.set(false);
    }
  }
}
