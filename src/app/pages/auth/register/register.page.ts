import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { email, form, FormField, maxLength, minLength, required, submit, validate } from '@angular/forms/signals';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormField, MatPrefix, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { IonContent, IonIcon, NavController, ToastController } from '@ionic/angular';

import { authErrorMessage } from '../../../core/auth/auth-error-messages';
import { INVITE_CODE_PATTERN } from '../../../core/auth/invite-code';
import { APP_ROUTES } from '../../../core/constants/app-brand';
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
  acceptedTerms: boolean;
}

@Component({
  selector: 'app-register',
  imports: [
    IonContent,
    IonIcon,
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

  protected readonly model = signal<RegisterModel>({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
    inviteCode: '',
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
    validate(p.inviteCode, ({ value }) =>
      !value().trim() || INVITE_CODE_PATTERN.test(value().trim())
        ? null
        : { kind: 'inviteCode', message: 'رمز الدعوة حروف إنجليزية وأرقام فقط' },
    );
    validate(p.acceptedTerms, ({ value }) =>
      value() ? null : { kind: 'terms', message: 'يجب الموافقة على الشروط والخصوصية' },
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
    await submit(this.form, async () => {
      const { name, email, password, inviteCode } = this.model();
      try {
        await this.session.register({ name, email, password, inviteCode });
      } catch (error) {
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
