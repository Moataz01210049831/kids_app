import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AlertController, IonContent, IonIcon, NavController } from '@ionic/angular';

import { APP_ROUTES } from '../../../core/constants/app-brand';
import { SessionStore } from '../../../core/state/session.store';
import { ButtonComponent, PageHeaderComponent, ParentModeService } from '../../../shared';

/** Safety rules the platform always applies (shown to reassure the parent; not switchable). */
const SAFETY_RULES = [
  { icon: 'shield-checkmark-outline', text: 'لا تُنشر أي رسمة قبل موافقتك ومراجعة المحتوى في المنصة.' },
  { icon: 'happy-outline', text: 'التعليقات مقتصرة على تشجيعات جاهزة، بدون كتابة نصوص حرّة.' },
  { icon: 'person-outline', text: 'يظهر الاسم المستعار والفئة العمرية فقط، وتاريخ الميلاد لا يراه أحد غيرك.' },
  {
    icon: 'lock-closed-outline',
    text: 'لوحة ولي الأمر محمية بكلمة مرور حسابك، وتُقفل تلقائيًا بعد 5 دقائق دون استخدام.',
  },
] as const;

@Component({
  selector: 'app-parent-settings',
  imports: [IonContent, IonIcon, ButtonComponent, PageHeaderComponent],
  templateUrl: './parent-settings.page.html',
  styleUrl: './parent-settings.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ParentSettingsPage {
  private readonly session = inject(SessionStore);
  private readonly alerts = inject(AlertController);
  private readonly nav = inject(NavController);
  protected readonly parentMode = inject(ParentModeService);

  protected readonly dashboardRoute = APP_ROUTES.parentDashboard;
  protected readonly safetyRules = SAFETY_RULES;
  protected readonly account = computed(() => this.session.parent());

  protected async signOut(): Promise<void> {
    const alert = await this.alerts.create({
      header: 'تسجيل الخروج',
      message: 'هل تريد تسجيل الخروج من حساب ولي الأمر؟',
      buttons: [
        { text: 'إلغاء', role: 'cancel' },
        {
          text: 'تسجيل الخروج',
          role: 'destructive',
          handler: () => {
            void this.session.signOut();
            void this.nav.navigateRoot(APP_ROUTES.login);
          },
        },
      ],
    });
    await alert.present();
  }
}
