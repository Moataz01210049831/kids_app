import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormField, MatPrefix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { AlertController, IonContent, IonIcon, ModalController, NavController } from '@ionic/angular';

import { ColoringDraftsStore } from '../../../coloring/state/coloring-drafts.store';
import { DELETE_DRAFTS_INPUT, wantsDraftsDeleted } from '../../../coloring/state/sign-out-options';
import { authErrorMessage } from '../../../core/auth/auth-error-messages';
import { APP_ROUTES, legalRoute } from '../../../core/constants/app-brand';
import { birthYearError, parseBirthYear } from '../../../core/legal/age-gate';
import { LEGAL_DOC_IDS, LEGAL_DOCUMENTS, LEGAL_VERSION } from '../../../core/legal/legal-documents.generated';
import { AuthError } from '../../../core/repositories/auth.repository';
import { DEVICE_SESSION } from '../../../core/repositories/device-session';
import { SessionStore } from '../../../core/state/session.store';
import { ButtonComponent, PageHeaderComponent, ParentPasswordDialogComponent } from '../../../shared';

/**
 * One-time acceptance of the current legal documents, for accounts created before them (or after a
 * new version). Accounts that never confirmed being an adult answer the neutral age gate here too.
 * The server records the acceptance; sharing stays refused until then.
 */
@Component({
  selector: 'app-terms-accept',
  imports: [
    IonContent,
    IonIcon,
    RouterLink,
    MatCheckbox,
    MatFormField,
    MatInput,
    MatPrefix,
    ButtonComponent,
    PageHeaderComponent,
  ],
  templateUrl: './terms-accept.page.html',
  styleUrl: './terms-accept.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TermsAcceptPage {
  private readonly session = inject(SessionStore);
  private readonly device = inject(DEVICE_SESSION);
  private readonly modals = inject(ModalController);
  private readonly nav = inject(NavController);
  private readonly alerts = inject(AlertController);
  private readonly coloringDrafts = inject(ColoringDraftsStore);

  protected readonly docs = LEGAL_DOC_IDS.map((id) => ({
    id,
    link: legalRoute(id),
    title: LEGAL_DOCUMENTS[id].ar.title,
  }));
  protected readonly needsBirthYear = this.session.needsAdultConfirmation;

  protected readonly birthYear = signal('');
  protected readonly accepted = signal(false);
  protected readonly touched = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The age gate refused: nothing more can be done here except signing out (neutral message). */
  protected readonly ageBlocked = signal(false);

  protected readonly birthYearMessage = computed(() => {
    if (!this.needsBirthYear() || !this.touched()) return null;
    return this.birthYear().trim() ? birthYearError(this.birthYear()) : 'اكتب سنة ميلادك';
  });
  protected readonly termsMessage = computed(() =>
    this.touched() && !this.accepted() ? 'يجب الموافقة على شروط الاستخدام وسياسة الخصوصية' : null,
  );

  protected setBirthYear(event: Event): void {
    this.birthYear.set((event.target as HTMLInputElement).value);
  }

  protected async submit(): Promise<void> {
    this.touched.set(true);
    if (this.busy() || this.ageBlocked() || this.birthYearMessage() || this.termsMessage()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      // After a restart the parent area starts locked: the server needs the password first.
      if (this.device.parentLocked() && !(await this.unlock())) return;
      await this.session.acceptTerms({
        termsVersion: LEGAL_VERSION,
        ...(this.needsBirthYear() ? { birthYear: parseBirthYear(this.birthYear()) ?? 0 } : {}),
      });
      await this.nav.navigateRoot(APP_ROUTES.home);
    } catch (error) {
      if (error instanceof AuthError && error.code === 'adult-required') this.ageBlocked.set(true);
      else this.error.set(authErrorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async signOut(): Promise<void> {
    const alert = await this.alerts.create({
      header: 'تسجيل الخروج',
      message: 'هل تريد تسجيل الخروج من هذا الجهاز؟',
      inputs: [DELETE_DRAFTS_INPUT],
      buttons: [
        { text: 'إلغاء', role: 'cancel' },
        { text: 'تسجيل الخروج', role: 'destructive' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss<{ values?: unknown }>();
    if (role !== 'destructive') return;
    if (wantsDraftsDeleted(data?.values)) await this.coloringDrafts.clearForCurrentAccount().catch(() => 0);
    await this.session.signOut();
    await this.nav.navigateRoot(APP_ROUTES.login);
  }

  private async unlock(): Promise<boolean> {
    const modal = await this.modals.create({
      component: ParentPasswordDialogComponent,
      componentProps: { purpose: 'unlock' },
      cssClass: 'app-dialog',
    });
    await modal.present();
    return (await modal.onDidDismiss()).role === 'confirm';
  }
}
