import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatFormField, MatPrefix, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { IonContent, IonIcon, NavController, ToastController } from '@ionic/angular';

import { authErrorMessage } from '../../../core/auth/auth-error-messages';
import { APP_ROUTES } from '../../../core/constants/app-brand';
import { normalizeDigits } from '../../../core/legal/age-gate';
import { SessionStore } from '../../../core/state/session.store';
import { ButtonComponent, PageHeaderComponent } from '../../../shared';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD_LENGTH = 8;

/** The typed code as 8 digits (Arabic digits, spaces and dashes accepted), or null. */
export function parseResetCode(raw: string): string | null {
  const code = normalizeDigits(raw).replace(/[\s-]/g, '');
  return /^\d{8}$/.test(code) ? code : null;
}

/**
 * Password recovery in two steps: the email (a code is sent only if it is registered, the answer is the
 * same either way), then the 8-digit code with the new password. Success ends every session of the
 * account, so the parent signs in again with the new password.
 */
@Component({
  selector: 'app-forgot-password',
  imports: [IonContent, IonIcon, MatFormField, MatInput, MatPrefix, MatSuffix, ButtonComponent, PageHeaderComponent],
  templateUrl: './forgot-password.page.html',
  styleUrl: './forgot-password.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ForgotPasswordPage {
  private readonly session = inject(SessionStore);
  private readonly nav = inject(NavController);
  private readonly toasts = inject(ToastController);

  protected readonly loginRoute = APP_ROUTES.login;
  protected readonly step = signal<'email' | 'code'>('email');
  protected readonly email = signal('');
  protected readonly code = signal('');
  protected readonly password = signal('');
  protected readonly confirm = signal('');
  protected readonly showPassword = signal(false);
  protected readonly touched = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly resent = signal(false);

  protected readonly emailMessage = computed(() => {
    if (!this.touched()) return null;
    if (!this.email().trim()) return 'اكتب البريد الإلكتروني';
    return EMAIL_PATTERN.test(this.email().trim()) ? null : 'البريد الإلكتروني غير صحيح';
  });
  protected readonly codeMessage = computed(() => {
    if (!this.touched() || this.step() !== 'code') return null;
    return parseResetCode(this.code()) ? null : 'اكتب الرمز المكوّن من 8 أرقام';
  });
  protected readonly passwordMessage = computed(() => {
    if (!this.touched() || this.step() !== 'code') return null;
    const length = this.password().length;
    if (length < MIN_PASSWORD_LENGTH) return `كلمة المرور ${MIN_PASSWORD_LENGTH} أحرف على الأقل`;
    return length > 128 ? 'كلمة المرور طويلة جدًا' : null;
  });
  protected readonly confirmMessage = computed(() => {
    if (!this.touched() || this.step() !== 'code') return null;
    return this.confirm() === this.password() ? null : 'كلمتا المرور غير متطابقتين';
  });

  protected set(field: 'email' | 'code' | 'password' | 'confirm', event: Event): void {
    this[field].set((event.target as HTMLInputElement).value);
  }

  protected async sendCode(event?: Event): Promise<void> {
    event?.preventDefault();
    this.touched.set(true);
    if (this.busy() || this.emailMessage()) return;
    await this.run(async () => {
      await this.session.requestPasswordReset(this.email().trim());
      this.resent.set(this.step() === 'code');
      this.step.set('code');
      this.touched.set(false);
    });
  }

  protected async resetPassword(event: Event): Promise<void> {
    event.preventDefault();
    this.touched.set(true);
    if (this.busy() || this.codeMessage() || this.passwordMessage() || this.confirmMessage()) return;
    await this.run(async () => {
      await this.session.resetPassword({
        email: this.email().trim(),
        code: parseResetCode(this.code())!,
        newPassword: this.password(),
      });
      const toast = await this.toasts.create({
        message: 'تم تغيير كلمة المرور، سجّل الدخول بكلمة المرور الجديدة',
        duration: 3500,
        position: 'top',
        color: 'success',
      });
      await toast.present();
      await this.nav.navigateRoot(APP_ROUTES.login);
    });
  }

  protected changeEmail(): void {
    this.step.set('email');
    this.code.set('');
    this.touched.set(false);
    this.error.set(null);
    this.resent.set(false);
  }

  private async run(work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await work();
    } catch (error) {
      this.error.set(authErrorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
