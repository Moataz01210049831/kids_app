import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IonIcon } from '@ionic/angular';

/** Section/field label with a purple outline icon (child profile form). */
@Component({
  selector: 'app-field-label',
  imports: [IonIcon],
  template: `
    <label class="field-label" [attr.for]="forId()" [attr.id]="labelId()">
      <ion-icon [name]="icon()" aria-hidden="true" />
      <span><ng-content /></span>
    </label>
  `,
  styles: `
    :host {
      display: block;
    }
    .field-label {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 0 0 10px;
      color: var(--app-ink);
      font-size: 19px;
      font-weight: 800;
    }
    ion-icon {
      flex: none;
      font-size: 26px;
      color: var(--app-brand-purple);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FieldLabelComponent {
  readonly icon = input.required<string>();
  /** id of the control this label describes. */
  readonly forId = input<string>();
  /** Optional id so groups can use aria-labelledby. */
  readonly labelId = input<string>();
}
