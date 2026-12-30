import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { email, form, FormField, maxLength, minLength, required, submit, validate } from '@angular/forms/signals';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormField, MatPrefix, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController, ToastController } from '@ionic/angular';

import { authErrorMessage } from '../../../core/auth/auth-error-messages';
import { INVITE_CODE_PATTERN } from '../../../core/auth/invite-code';
import { APP_ROUTES, legalRoute } from '../../../core/constants/app-brand';
import { birthYearError, parseBirthYear } from '../../../core/legal/age-gate';
import { LEGAL_VERSION } from '../../../core/legal/legal-documents.generated';
import { AuthError } from '../../../core/repositories/auth.repository';
import { SessionStore } from '../../../core/state/session.store';
import {
  AuthCardComponent,
  BackButtonComponent,
  ButtonComponent,
  FieldErrorComponent,
  LogoComponent,
} from '../../../shared';

interface RegisterModel {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
  inviteCode: string;
  /** Neutral age gate: empty at first (no preset value), checked by the server, never stored. */
  birthYear: string;
  acceptedTerms: boolean;
}

@Component({
  selector: 'app-register',
  imports: [
    IonContent,
    IonIcon,
    RouterLink,
    MatFormField,
    MatInput,
    MatPrefix,
    MatSuffix,
    MatCheckbox,
    FormField,
    BackButtonComponent,
    ButtonComponent,
    FieldErrorComponent,
    LogoComponent,
    AuthCardComponent,
  ],
  templateUrl: './register.page.html',
  styleUrl: './register.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegisterPage {
  private readonly session = inject(SessionStore);
  private readonly nav = inject(NavController);
  private readonly toasts = inject(ToastController);

  protected readonly startRoute = APP_ROUTES.start;
  protected readonly termsLink = legalRoute('terms');
  protected readonly privacyLink = legalRoute('privacy');
  protected readonly guidelinesLink = legalRoute('community-guidelines');
  /** The age gate refused: the form stays closed for this visit (neutral message, no account). */
  protected readonly ageBlocked = signal(false);
  /** Shown only when the server asks for an invitation code (closed beta); hidden when sign-up is open. */
  protected readonly needsInvite = signal(false);

  protected readonly model = signal<RegisterModel>({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
    inviteCode: '',
    birthYear: '',
    acceptedTerms: false,
  });

  protected readonly form = form(this.model, (p) => {
    required(p.name, { message: 'اكتب اسم ولي الأمر' });
    minLength(p.name, 2, { message: 'الاسم حرفان على الأقل' });
    maxLength(p.name, 60, { message: 'الاسم 60 حرفاً على الأكثر' });
    required(p.email, { message: 'اكتب البريد الإلكتروني' });
    email(p.email, { message: 'البريد الإلكتروني غير صحيح' });
    required(p.password, { message: 'اكتب كلمة المرور' });
    minLength(p.password, 8, { message: 'كلمة المرور 8 أحرف على الأقل' });
    maxLength(p.password, 128, { message: 'كلمة المرور 128 حرفاً على الأكثر' });
    required(p.confirmPassword, { message: 'أعد كتابة كلمة المرور' });
    validate(p.confirmPassword, ({ value, valueOf }) =>
      value() && value() !== valueOf(p.password) ? { kind: 'mismatch', message: 'كلمتا المرور غير متطابقتين' } : null,
    );
    validate(p.inviteCode, ({ value }) => {
      if (!this.needsInvite()) return null;
      if (!value().trim()) return { kind: 'required', message: 'اكتب رمز الدعوة' };
      return INVITE_CODE_PATTERN.test(value().trim())
        ? null
        : { kind: 'inviteCode', message: 'رمز الدعوة حروف إنجليزية وأرقام فقط' };
    });
    required(p.birthYear, { message: 'اكتب سنة ميلادك' });
    validate(p.birthYear, ({ value }) => {
      const message = value().trim() ? birthYearError(value()) : null;
      return message ? { kind: 'birthYear', message } : null;
    });
    validate(p.acceptedTerms, ({ value }) =>
      value() ? null : { kind: 'terms', message: 'يجب الموافقة على شروط الاستخدام وسياسة الخصوصية' },
    );
  });

  protected readonly showPassword = signal(false);
  protected readonly showConfirm = signal(false);

  protected setTerms(checked: boolean): void {
    this.form.acceptedTerms().value.set(checked);
    this.form.acceptedTerms().markAsTouched();
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.ageBlocked()) return;
    await submit(this.form, async () => {
      const { name, email, password, inviteCode, birthYear } = this.model();
      try {
        await this.session.register({
          name,
          email,
          password,
          inviteCode: this.needsInvite() ? inviteCode : undefined,
          termsVersion: LEGAL_VERSION,
          birthYear: parseBirthYear(birthYear) ?? 0,
        });
      } catch (error) {
        if (error instanceof AuthError && error.code === 'adult-required') {
          this.ageBlocked.set(true);
          return undefined;
        }
        if (error instanceof AuthError && error.code === 'invite-required') this.needsInvite.set(true);
        const toast = await this.toasts.create({
          message: authErrorMessage(error),
          duration: 3500,
          position: 'top',
          color: 'danger',
        });
        await toast.present();
        return undefined;
      }
      // New root: the back button must not lead back to the sign-up form.
      await this.nav.navigateRoot(APP_ROUTES.newChild);
      return undefined;
    });
  }
}
