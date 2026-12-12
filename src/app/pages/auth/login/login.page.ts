import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { email, form, FormField, required, submit } from '@angular/forms/signals';
import { MatFormField, MatPrefix, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { Router } from '@angular/router';
import { IonContent, IonIcon, NavController, ToastController } from '@ionic/angular';

import { authErrorMessage } from '../../../core/auth/auth-error-messages';
import { APP_ROUTES } from '../../../core/constants/app-brand';
import { ChildrenStore } from '../../../core/state/children.store';
import { SessionStore } from '../../../core/state/session.store';
import { AuthCardComponent, ButtonComponent, FieldErrorComponent, LogoComponent, RaysComponent } from '../../../shared';

interface LoginModel {
  email: string;
  password: string;
}

@Component({
  selector: 'app-login',
  imports: [
    IonContent,
    IonIcon,
    MatFormField,
    MatInput,
    MatPrefix,
    MatSuffix,
    FormField,
    AuthCardComponent,
    ButtonComponent,
    FieldErrorComponent,
    LogoComponent,
    RaysComponent,
  ],
  templateUrl: './login.page.html',
  styleUrl: './login.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginPage {
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);
  private readonly children = inject(ChildrenStore);
  private readonly toasts = inject(ToastController);
  private readonly nav = inject(NavController);

  protected readonly model = signal<LoginModel>({ email: '', password: '' });

  protected readonly form = form(this.model, (p) => {
    required(p.email, { message: 'اكتب البريد الإلكتروني' });
    email(p.email, { message: 'البريد الإلكتروني غير صحيح' });
    required(p.password, { message: 'اكتب كلمة المرور' });
  });

  protected readonly showPassword = signal(false);

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    await submit(this.form, async () => {
      try {
        await this.session.login(this.model());
      } catch (error) {
        await this.showError(authErrorMessage(error));
        return undefined;
      }
      await this.children.ensureProfiles();
      // Unknown (offline) → the picker, which shows the error and a retry.
      const known = this.children.hasLoadedProfiles();
      const next = !known || this.children.hasChildren() ? APP_ROUTES.home : APP_ROUTES.newChild;
      // New root: the back button must not lead back to the sign-in form.
      await this.nav.navigateRoot(next);
      return undefined;
    });
  }

  private async showError(message: string): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 3500, position: 'top', color: 'danger' });
    await toast.present();
  }

  protected goToRegister(): void {
    this.router.navigateByUrl(APP_ROUTES.register);
  }

  /** TODO: password reset screen/API. */
  protected async forgotPassword(): Promise<void> {
    const toast = await this.toasts.create({
      message: 'استعادة كلمة المرور ستتوفر قريباً',
      duration: 2500,
      position: 'top',
      color: 'primary',
    });
    await toast.present();
  }
}
