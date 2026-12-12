import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';

import { APP_ROUTES, artworkRoute } from '../../../core/constants/app-brand';
import { ageGroupById, avatarById } from '../../../core/constants/catalog';
import { statusBadge } from '../../../core/domain/artwork-status';
import { ArtworkStore } from '../../../core/state/artwork.store';
import { ChildrenStore } from '../../../core/state/children.store';
import { ButtonComponent, StateViewComponent, TopBarComponent } from '../../../shared';

/** The child's own space: their artworks with moderation status. TODO: full profile design. */
@Component({
  selector: 'app-me',
  imports: [RouterLink, IonContent, IonIcon, ButtonComponent, StateViewComponent, TopBarComponent],
  templateUrl: './me.page.html',
  styleUrl: './me.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MePage {
  private readonly children = inject(ChildrenStore);
  private readonly artworks = inject(ArtworkStore);

  protected readonly statusBadge = statusBadge;
  protected readonly artworkRoute = artworkRoute;
  protected readonly routes = APP_ROUTES;

  protected readonly profile = computed(() => {
    const child = this.children.activeChild();
    if (!child) return null;
    return { name: child.nickname, age: ageGroupById(child.ageGroup).short, avatar: avatarById(child.avatarId) };
  });
  protected readonly mine = this.artworks.mine;
}
