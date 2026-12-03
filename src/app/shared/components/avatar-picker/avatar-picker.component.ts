import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { IonIcon } from '@ionic/angular';

import type { Avatar, AvatarId } from '../../../core/models';

/**
 * Row of cartoon avatars; one can be selected.
 * Two-way bindable with a signal: <app-avatar-picker [avatars]="avatars" [(selected)]="avatarId" />
 */
@Component({
  selector: 'app-avatar-picker',
  imports: [IonIcon],
  template: `
    <div class="avatars" role="radiogroup" [attr.aria-labelledby]="labelledBy()">
      @for (avatar of avatars(); track avatar.id) {
        <button
          type="button"
          role="radio"
          class="avatar"
          [class.avatar--selected]="avatar.id === selected()"
          [attr.aria-checked]="avatar.id === selected()"
          [attr.aria-label]="avatar.label"
          (click)="selected.set(avatar.id)"
        >
          <img [src]="avatar.src" alt="" />
          @if (avatar.id === selected()) {
            <span class="avatar__check" aria-hidden="true"><ion-icon name="checkmark" /></span>
          }
        </button>
      }
    </div>
  `,
  styles: `
    .avatars {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 1.4cqw;
    }
    .avatar {
      position: relative;
      aspect-ratio: 1;
      padding: 0;
      border: 2px solid #fff;
      border-radius: 18px;
      background: #eef0fc;
      box-shadow: 0 4px 12px rgba(42, 10, 110, 0.08);
      cursor: pointer;
      transition:
        transform 0.15s,
        border-color 0.15s;
    }
    .avatar img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
      border-radius: 16px;
    }
    .avatar:active {
      transform: scale(0.95);
    }
    .avatar--selected {
      border: 3px solid var(--app-brand-purple);
      transform: scale(1.04);
    }
    .avatar__check {
      position: absolute;
      top: -9px;
      right: -9px;
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border: 2px solid #fff;
      border-radius: 50%;
      background: var(--app-brand-purple);
      color: #fff;
      font-size: 16px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AvatarPickerComponent {
  readonly avatars = input.required<readonly Avatar[]>();
  readonly selected = model.required<AvatarId>();
  readonly labelledBy = input<string>();
}
