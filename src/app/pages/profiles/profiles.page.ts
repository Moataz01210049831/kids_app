import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { AlertController, IonContent, IonIcon, NavController, ToastController } from '@ionic/angular';

import { ColoringDraftsStore } from '../../coloring/state/coloring-drafts.store';
import { DELETE_DRAFTS_INPUT, wantsDraftsDeleted } from '../../coloring/state/sign-out-options';
import { authErrorMessage } from '../../core/auth/auth-error-messages';
import { childrenErrorMessage } from '../../core/children/children-error-messages';
import { APP_ROUTES } from '../../core/constants/app-brand';
import { ageGroupById, avatarById } from '../../core/constants/catalog';
import { AuthError } from '../../core/repositories/auth.repository';
import { ChildrenStore } from '../../core/state/children.store';
import {
  clearLegacyArtworks,
  clearLegacyChildProfiles,
  legacyArtworkCount,
  legacyChildProfileCount,
} from '../../core/state/legacy-local-data';
import { SessionStore } from '../../core/state/session.store';
import { LogoComponent, ParentModeService, RaysComponent, StateViewComponent } from '../../shared';

interface ProfileCard {
  id: string;
  name: string;
  age: string;
  avatarSrc: string;
  tint: string;
  current: boolean;
}

/**
 * "من يشاهد الآن؟". In parent mode it lists the parent's active children (also while the parent area is
 * locked); in child mode the siblings. Choosing a child asks the server for a child session; the parent
 * card needs the account password whenever the parent area isn't unlocked.
 */
@Component({
  selector: 'app-profiles',
  imports: [IonContent, IonIcon, LogoComponent, RaysComponent, StateViewComponent],
  templateUrl: './profiles.page.html',
  styleUrl: './profiles.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfilesPage {
  private readonly nav = inject(NavController);
  private readonly session = inject(SessionStore);
  private readonly coloringDrafts = inject(ColoringDraftsStore);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  private readonly children = inject(ChildrenStore);
  private readonly parentMode = inject(ParentModeService);

  /** One action at a time (prevents double taps starting two sessions). */
  protected readonly busy = signal<string | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly loading = computed(() => this.children.loading() && !this.children.hasLoadedProfiles());

  protected readonly cards = computed<ProfileCard[]>(() => {
    const currentId = this.children.activeChild()?.id;
    return this.children.profiles().map((child) => {
      const avatar = avatarById(child.avatarId);
      return {
        id: child.id,
        name: child.nickname,
        age: ageGroupById(child.ageGroup).short,
        avatarSrc: avatar.src,
        tint: avatar.tint,
        current: child.id === currentId,
      };
    });
  });

  ionViewWillEnter(): void {
    void this.load();
    if (this.session.isParentUnlocked()) void this.offerLegacyCleanup();
  }

  protected async load(): Promise<void> {
    this.loadError.set(null);
    try {
      await this.children.loadProfiles();
    } catch (error) {
      this.loadError.set(childrenErrorMessage(error));
    }
  }

  protected async openChild(card: ProfileCard): Promise<void> {
    if (this.busy()) return;
    this.busy.set(card.id);
    try {
      await this.children.select(card.id);
      // New root: back from the child area must not return to sign-in screens.
      await this.nav.navigateRoot(APP_ROUTES.kidHome);
    } catch (error) {
      if (error instanceof AuthError && error.code === 'session-expired') {
        await this.nav.navigateRoot(APP_ROUTES.login);
        return;
      }
      await this.toast(authErrorMessage(error));
      if (error instanceof AuthError && error.code === 'child-unavailable') void this.load();
    } finally {
      this.busy.set(null);
    }
  }

  protected async addChild(): Promise<void> {
    if (this.busy()) return;
    this.busy.set('add');
    try {
      if (await this.parentMode.ensureUnlocked()) await this.nav.navigateForward(APP_ROUTES.newChild);
    } finally {
      this.busy.set(null);
    }
  }

  /** Parent dashboard: the account password whenever the parent area isn't unlocked. */
  protected async openParentDashboard(): Promise<void> {
    if (this.busy()) return;
    this.busy.set('parent');
    try {
      await this.parentMode.enter();
    } finally {
      this.busy.set(null);
    }
  }

  /** Asks first, then signs this device out completely (no password needed, also from child mode). */
  protected async signOut(): Promise<void> {
    const alert = await this.alerts.create({
      header: 'تسجيل الخروج',
      message: 'هل تريد تسجيل الخروج من حساب ولي الأمر على هذا الجهاز؟',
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

  /**
   * Development builds kept mock child profiles on the device. They are never uploaded or linked to the
   * account: the parent is told and decides whether to delete them from this device.
   */
  private async offerLegacyCleanup(): Promise<void> {
    const profiles = legacyChildProfileCount();
    const artworks = legacyArtworkCount();
    if (profiles === 0 && artworks === 0) return;
    const found = [profiles > 0 ? 'ملفات أطفال تجريبية' : '', artworks > 0 ? 'رسومات تجريبية' : '']
      .filter(Boolean)
      .join(' و');
    const alert = await this.alerts.create({
      header: 'ملفات تجريبية قديمة',
      message:
        `وجدنا ${found} محفوظة على هذا الجهاز من نسخة سابقة من التطبيق. ` +
        'لن تُرفع إلى حسابك ولن تُربط به. هل تريد حذفها من هذا الجهاز؟',
      buttons: [
        { text: 'لاحقًا', role: 'cancel' },
        {
          text: 'حذف من الجهاز',
          role: 'destructive',
          handler: () => {
            clearLegacyChildProfiles();
            clearLegacyArtworks();
          },
        },
      ],
    });
    await alert.present();
  }

  private async toast(message: string): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 3500, position: 'top', color: 'danger' });
    await toast.present();
  }
}
