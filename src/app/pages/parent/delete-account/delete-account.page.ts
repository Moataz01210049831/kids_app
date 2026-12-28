import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormField, MatPrefix, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController, ToastController } from '@ionic/angular';

import { ColoringDraftsStore } from '../../../coloring/state/coloring-drafts.store';
import { authErrorMessage } from '../../../core/auth/auth-error-messages';
import { APP_ROUTES, legalRoute } from '../../../core/constants/app-brand';
import { AUTH_REPOSITORY, AuthError } from '../../../core/repositories/auth.repository';
import { SessionStore } from '../../../core/state/session.store';
import { ButtonComponent, PageHeaderComponent } from '../../../shared';

/** What the deletion removes (kept in step with the account deletion document). */
const DELETED = [
  'حساب ولي الأمر: الاسم والبريد الإلكتروني وكلمة المرور.',
  'كل ملفات الأطفال وإبداعاتهم وصورها، المنشورة منها والخاصة.',
  'التشجيعات والبلاغات والإخفاءات المرتبطة بأطفالك.',
  'تسجيل الدخول على كل الأجهزة.',
] as const;

/**
 * Deletes the parent account and everything in it, right away, after the account password and an
 * explicit confirmation. The server does the work (and finishes it if it is interrupted).
 */
@Component({
  selector: 'app-delete-account',
  imports: [
    IonContent,
    IonIcon,
    RouterLink,
    MatCheckbox,
    MatFormField,
    MatInput,
    MatPrefix,
    MatSuffix,
    ButtonComponent,
    PageHeaderComponent,
  ],
  templateUrl: './delete-account.page.html',
  styleUrl: './delete-account.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DeleteAccountPage {
  private readonly session = inject(SessionStore);
  private readonly auth = inject(AUTH_REPOSITORY);
  private readonly coloringDrafts = inject(ColoringDraftsStore);
  private readonly nav = inject(NavController);
  private readonly toasts = inject(ToastController);

  protected readonly settingsRoute = APP_ROUTES.parentSettings;
  protected readonly deletionDoc = legalRoute('privacy');
  protected readonly deleted = DELETED;
  protected readonly email = computed(() => this.session.parent()?.email ?? '');

  protected readonly password = signal('');
  protected readonly showPassword = signal(false);
  protected readonly confirmed = signal(false);
  protected readonly touched = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly passwordMessage = computed(() => (this.touched() && !this.password() ? 'اكتب كلمة المرور' : null));
  protected readonly confirmMessage = computed(() =>
    this.touched() && !this.confirmed() ? 'أكّد أنك تفهم أن الحذف نهائي' : null,
  );

  protected setPassword(event: Event): void {
    this.password.set((event.target as HTMLInputElement).value);
  }

  protected async submit(event?: Event): Promise<void> {
    event?.preventDefault();
    this.touched.set(true);
    if (this.busy() || this.passwordMessage() || this.confirmMessage()) return;
    this.busy.set(true);
    this.error.set(null);
    const uid = this.auth.user()?.uid ?? '';
    try {
      await this.session.deleteAccount(this.password());
    } catch (error) {
      this.error.set(
        error instanceof AuthError && error.code === 'invalid-credentials'
          ? 'كلمة المرور غير صحيحة'
          : authErrorMessage(error),
      );
      this.busy.set(false);
      return;
    }
    // The account is gone: its coloring drafts leave this device too.
    await this.coloringDrafts.clearForUser(uid).catch(() => 0);
    const toast = await this.toasts.create({
      message: 'تم حذف الحساب وكل بياناته',
      duration: 3500,
      position: 'top',
      color: 'success',
    });
    await toast.present();
    await this.nav.navigateRoot(APP_ROUTES.start);
  }
}
