import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertController, IonContent, IonIcon, NavController, ToastController } from '@ionic/angular';

import { ColoringDraftsStore } from '../../../coloring/state/coloring-drafts.store';
import { DELETE_DRAFTS_INPUT, wantsDraftsDeleted } from '../../../coloring/state/sign-out-options';
import { artworkErrorMessage } from '../../../core/artworks/artwork-error-messages';
import { APP_ROUTES, legalRoute } from '../../../core/constants/app-brand';
import { avatarById } from '../../../core/constants/catalog';
import { LEGAL_DOC_IDS, LEGAL_DOCUMENTS } from '../../../core/legal/legal-documents.generated';
import type { AvatarId } from '../../../core/models';
import { ARTWORK_REPOSITORY } from '../../../core/repositories/artwork.repository';
import { ChildrenStore } from '../../../core/state/children.store';
import { SessionStore } from '../../../core/state/session.store';
import { ButtonComponent, PageHeaderComponent, ParentModeService } from '../../../shared';

/** Safety rules the platform always applies (shown to reassure the parent; not switchable). */
const SAFETY_RULES = [
  { icon: 'shield-checkmark-outline', text: 'لا تُنشر أي رسمة قبل موافقتك ومراجعة المحتوى في المنصة.' },
  { icon: 'happy-outline', text: 'التعليقات مقتصرة على تشجيعات جاهزة، بدون كتابة نصوص حرّة.' },
  {
    icon: 'person-outline',
    text: 'يظهر الاسم المستعار والصورة الرمزية فقط، والعمر وتاريخ الميلاد لا يراهما أحد غيرك.',
  },
  {
    icon: 'lock-closed-outline',
    text: 'لوحة ولي الأمر محمية بكلمة مرور حسابك، وتُقفل تلقائيًا بعد 5 دقائق دون استخدام.',
  },
] as const;

@Component({
  selector: 'app-parent-settings',
  imports: [IonContent, IonIcon, RouterLink, ButtonComponent, PageHeaderComponent],
  templateUrl: './parent-settings.page.html',
  styleUrl: './parent-settings.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ParentSettingsPage {
  private readonly session = inject(SessionStore);
  private readonly coloringDrafts = inject(ColoringDraftsStore);
  private readonly alerts = inject(AlertController);
  private readonly nav = inject(NavController);
  private readonly toasts = inject(ToastController);
  protected readonly parentMode = inject(ParentModeService);
  private readonly artworks = inject(ARTWORK_REPOSITORY);
  private readonly children = inject(ChildrenStore);

  protected readonly dashboardRoute = APP_ROUTES.parentDashboard;
  protected readonly deleteAccountRoute = APP_ROUTES.deleteAccount;
  protected readonly safetyRules = SAFETY_RULES;
  protected readonly legalDocs = LEGAL_DOC_IDS.map((id) => ({
    id,
    link: legalRoute(id),
    title: LEGAL_DOCUMENTS[id].ar.title,
  }));
  protected readonly account = computed(() => this.session.parent());

  /** Artists the children hid in Explore; only the parent can show them again. */
  protected readonly blocked = resource({
    loader: async () => {
      const [list] = await Promise.all([this.artworks.blockedArtists(), this.children.loadChildren().catch(() => [])]);
      return list;
    },
  });
  protected readonly blockedRows = computed(() => {
    if (!this.blocked.hasValue()) return [];
    const names = new Map(this.children.children().map((c) => [c.id, c.nickname]));
    return this.blocked.value().map((b) => ({
      id: b.id,
      nickname: b.artist.nickname,
      avatar: avatarById(b.artist.avatarId as AvatarId),
      childName: names.get(b.childId) ?? '',
    }));
  });
  protected readonly unblocking = signal<string | null>(null);

  protected async unblock(id: string, nickname: string): Promise<void> {
    if (this.unblocking()) return;
    this.unblocking.set(id);
    try {
      await this.artworks.unblockArtist(id);
      this.blocked.update((list) => list?.filter((b) => b.id !== id));
      await this.showToast(`ستظهر رسومات «${nickname}» مرة أخرى`);
    } catch (error) {
      await this.showToast(artworkErrorMessage(error));
      this.blocked.reload();
    } finally {
      this.unblocking.set(null);
    }
  }

  private async showToast(message: string): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 2500, position: 'bottom' });
    await toast.present();
  }

  protected async signOut(): Promise<void> {
    const alert = await this.alerts.create({
      header: 'تسجيل الخروج',
      message: 'هل تريد تسجيل الخروج من حساب ولي الأمر؟',
      inputs: [DELETE_DRAFTS_INPUT],
      buttons: [
        { text: 'إلغاء', role: 'cancel' },
        {
          text: 'تسجيل الخروج',
          role: 'destructive',
          handler: (values: unknown) => {
            void this.signOutNow(wantsDraftsDeleted(values));
          },
        },
      ],
    });
    await alert.present();
  }

  /** Coloring drafts are deleted first when asked (the account must still be known for that). */
  private async signOutNow(deleteDrafts: boolean): Promise<void> {
    if (deleteDrafts) await this.coloringDrafts.clearForCurrentAccount().catch(() => 0);
    void this.session.signOut();
    void this.nav.navigateRoot(APP_ROUTES.login);
  }

  protected async clearColoringDrafts(): Promise<void> {
    const alert = await this.alerts.create({
      header: 'مسح مسودات التلوين',
      message: 'سنحذف تلوين كل أطفالك غير المكتمل من هذا الجهاز فقط. لا يمكن التراجع عن ذلك.',
      buttons: [
        { text: 'إلغاء', role: 'cancel' },
        {
          text: 'مسح',
          role: 'destructive',
          handler: () => {
            void this.coloringDrafts.clearForCurrentAccount().then(async (count) => {
              const toast = await this.toasts.create({
                message: count ? 'تم مسح مسودات التلوين من هذا الجهاز' : 'لا توجد مسودات تلوين على هذا الجهاز',
                duration: 2500,
                position: 'bottom',
              });
              await toast.present();
            });
          },
        },
      ],
    });
    await alert.present();
  }
}
