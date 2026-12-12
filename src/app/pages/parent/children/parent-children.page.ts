import { ChangeDetectionStrategy, Component, inject, resource } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';

import { APP_ROUTES, editChildRoute } from '../../../core/constants/app-brand';
import { ParentReviewService } from '../../../core/services/parent-review.service';
import { ChildrenStore } from '../../../core/state/children.store';
import { ChildProfileCardComponent, PageHeaderComponent, StateViewComponent } from '../../../shared';

/** The parent's children (from the server) with their activity; tap a profile to edit, pause or delete it. */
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
  private readonly children = inject(ChildrenStore);

  protected readonly dashboardRoute = APP_ROUTES.parentDashboard;
  protected readonly loader = resource({
    loader: () => Promise.all([this.children.loadChildren(), this.review.load()]),
  });
  protected readonly summaries = this.review.childSummaries;

  protected editChild(id: string): void {
    void this.nav.navigateForward(editChildRoute(id));
  }

  protected addChild(): void {
    void this.nav.navigateForward(APP_ROUTES.newChild, { queryParams: { from: 'parent' } });
  }
}
