import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { ageGroupById, avatarById } from '../../../core/constants/catalog';
import type { ChildProfile } from '../../../core/models';

/**
 * Child card for the parent area: cartoon avatar, nickname and age group on the avatar's tint.
 * Shows only the nickname and age group (no other personal details).
 */
@Component({
  selector: 'app-child-profile-card',
  template: `
    <img class="avatar" [src]="avatar().src" alt="" />
    <span class="name">{{ child().nickname }}</span>
    <span class="age">{{ age() }}</span>
    <ng-content />
  `,
  styleUrl: './child-profile-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.--tint]': 'avatar().tint' },
})
export class ChildProfileCardComponent {
  readonly child = input.required<ChildProfile>();

  protected readonly avatar = computed(() => avatarById(this.child().avatarId));
  protected readonly age = computed(() => ageGroupById(this.child().ageGroup).short);
}
