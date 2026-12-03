import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { IonButton, IonIcon, IonSpinner } from '@ionic/angular';

/**
 * Variants seen across the design:
 * - primary:        purple gradient (ابدأ الآن، التالي، إنشاء الحساب، نشر الإبداع)
 * - success:        green (الموافقة والنشر)
 * - danger-outline: red outline (رفض)
 * - outline:        purple outline / chip-like secondary action
 * - ghost:          text-only (تخطي)
 */
export type AppButtonVariant = 'primary' | 'success' | 'danger-outline' | 'outline' | 'ghost';
export type AppButtonSize = 'md' | 'lg';

@Component({
  selector: 'app-button',
  imports: [IonButton, IonIcon, IonSpinner],
  templateUrl: './button.component.html',
  styleUrl: './button.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.block]': 'block()' },
})
export class ButtonComponent {
  readonly variant = input<AppButtonVariant>('primary');
  readonly size = input<AppButtonSize>('md');
  readonly type = input<'button' | 'submit'>('button');
  readonly block = input(true);
  readonly disabled = input(false);
  readonly loading = input(false);
  /** Ionicon name, e.g. "paper-plane-outline". Register it in shared/icons.ts. */
  readonly icon = input<string>();
  readonly iconPosition = input<'start' | 'end'>('start');
  /** The design draws arrows for RTL already, so Ionic's automatic mirroring is off by default. */
  readonly iconFlipRtl = input(false);

  readonly pressed = output<MouseEvent>();

  protected readonly isDisabled = computed(() => this.disabled() || this.loading());
  protected readonly classes = computed(() => `app-btn app-btn--${this.variant()} app-btn--${this.size()}`);
  protected readonly showIcon = computed(() => !!this.icon() && !this.loading());

  protected onClick(event: MouseEvent): void {
    if (!this.isDisabled()) {
      this.pressed.emit(event);
    }
  }
}
