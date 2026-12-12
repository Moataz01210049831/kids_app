import { ChangeDetectionStrategy, Component, inject, resource } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';

import { APP_ROUTES } from '../../../core/constants/app-brand';
import { ParentReviewService } from '../../../core/services/parent-review.service';
import { ChildProfileCardComponent, PageHeaderComponent, StateViewComponent } from '../../../shared';

/** The parent's children with their activity. TODO: edit / remove a profile once designed. */
@Component({
  selector: 'app-parent-children',
  imports: [IonContent, IonIcon, ChildProfileCardComponent, PageHeaderComponent, StateViewComponent],
  templateUrl: './parent-children.page.html',
  styleUrl: './parent-children.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ParentChildrenPage {
  private readonly review = inject(ParentReviewService);
  private readonly nav = inject(NavController);

  protected readonly dashboardRoute = APP_ROUTES.parentDashboard;
  protected readonly loader = resource({ loader: () => this.review.load() });
  protected readonly summaries = this.review.childSummaries;

  protected addChild(): void {
    void this.nav.navigateForward(APP_ROUTES.newChild, { queryParams: { from: 'parent' } });
  }
}
