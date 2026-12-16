import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { IonContent, ToastController } from '@ionic/angular';

import { artworkErrorMessage } from '../../../core/artworks/artwork-error-messages';
import { APP_ROUTES } from '../../../core/constants/app-brand';
import { ParentReviewService } from '../../../core/services/parent-review.service';
import {
  ApprovalCardComponent,
  ButtonComponent,
  PageHeaderComponent,
  ReviewActionsService,
  StateViewComponent,
} from '../../../shared';

const MB = 1024 * 1024;

/**
 * The parent's view of their children's artworks (all private in this phase): preview and delete.
 * Approving and publishing come in a later phase.
 */
@Component({
  selector: 'app-approvals',
  imports: [IonContent, ApprovalCardComponent, ButtonComponent, PageHeaderComponent, StateViewComponent],
  templateUrl: './approvals.page.html',
  styleUrl: './approvals.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ApprovalsPage {
  private readonly review = inject(ParentReviewService);
  private readonly toasts = inject(ToastController);
  protected readonly actions = inject(ReviewActionsService);

  protected readonly dashboardRoute = APP_ROUTES.parentDashboard;
  protected readonly loader = resource({ loader: () => this.review.load() });

  protected readonly items = this.review.ownArtworks;
  protected readonly hasMore = this.review.hasMore;
  protected readonly loadingMore = signal(false);
  protected readonly usage = computed(() => {
    const usage = this.review.usage();
    if (!usage) return null;
    const used =
      usage.usedBytes < MB ? `${Math.ceil(usage.usedBytes / 1024)} ك.ب` : `${(usage.usedBytes / MB).toFixed(1)} م.ب`;
    return { used, limit: Math.round(usage.limitBytes / MB) };
  });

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
