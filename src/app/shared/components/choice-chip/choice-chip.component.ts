import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { IonIcon } from '@ionic/angular';

/** Toggleable option card (interests on the child profile, artwork categories, filters). */
@Component({
  selector: 'app-choice-chip',
  imports: [IonIcon],
  template: `
    <button
      type="button"
      class="chip"
      [class.chip--selected]="selected()"
      [class.chip--corner]="checkStyle() === 'corner'"
      [attr.aria-pressed]="selected()"
      (click)="toggled.emit()"
    >
      @if (selected()) {
        <span class="chip__check" aria-hidden="true"><ion-icon name="checkmark" /></span>
      }
      <span class="chip__label">{{ label() }}</span>
      @if (icon()) {
        <ion-icon class="chip__icon" [name]="icon()" aria-hidden="true" />
      }
      @if (emoji()) {
        <span class="chip__emoji" aria-hidden="true">{{ emoji() }}</span>
      }
    </button>
  `,
  styles: `
    :host {
      display: block;
    }
    .chip {
      width: 100%;
      min-height: 52px;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      padding: 6px 8px;
      border: 1.5px solid #e3ddf2;
      border-radius: 18px;
      background: #fff;
      color: var(--app-ink);
      font: inherit;
      font-size: 16px;
      font-weight: 800;
      white-space: nowrap;
      box-shadow: 0 4px 12px rgba(42, 10, 110, 0.06);
      cursor: pointer;
      transition:
        background 0.15s,
        border-color 0.15s,
        transform 0.1s;
    }
    .chip:active {
      transform: scale(0.97);
    }
    .chip--selected {
      background: #f3edfd;
      border-color: #a98be6;
      color: var(--app-brand-purple);
    }
    .chip__check {
      display: grid;
      place-items: center;
      flex: none;
      width: 21px;
      height: 21px;
      border-radius: 50%;
      background: var(--app-brand-purple);
      color: #fff;
      font-size: 13px;
    }
    .chip__icon {
      font-size: 26px;
      color: var(--app-brand-purple);
    }
    /* Corner variant: the check sits on the top-right corner (create artwork categories) */
    .chip {
      position: relative;
    }
    .chip--corner .chip__check {
      position: absolute;
      top: -9px;
      inset-inline-start: -7px;
      border: 2px solid #fff;
      width: 25px;
      height: 25px;
    }
    .chip__emoji {
      font-size: 19px;
      line-height: 1;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChoiceChipComponent {
  readonly label = input.required<string>();
  readonly emoji = input<string>();
  /** Ionicon shown after the label. */
  readonly icon = input<string>();
  readonly checkStyle = input<'inline' | 'corner'>('inline');
  readonly selected = input(false);
  readonly toggled = output<void>();
}
