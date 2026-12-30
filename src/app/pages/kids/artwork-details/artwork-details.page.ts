import { ChangeDetectionStrategy, Component, computed, inject, input, resource, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  ActionSheetController,
  AlertController,
  IonContent,
  IonIcon,
  ModalController,
  ToastController,
} from '@ionic/angular';

import { artworkErrorMessage } from '../../../core/artworks/artwork-error-messages';
import { ArtworkImageCache } from '../../../core/artworks/artwork-image-cache';
import { APP_ROUTES } from '../../../core/constants/app-brand';
import {
  REACTIONS,
  REPORT_REASONS,
  avatarById,
  reactionById,
  rejectionReasonById,
} from '../../../core/constants/catalog';
import { canRequestPublication, statusBadge } from '../../../core/domain/artwork-status';
import type { Artwork, ReactionId, ReportReasonId } from '../../../core/models';
import { ArtworkError } from '../../../core/repositories/artwork.repository';
import { ExploreStore } from '../../../core/state/explore.store';
import { MyArtworksStore } from '../../../core/state/my-artworks.store';
import {
  type ArtworkEdit,
  ArtworkImageComponent,
  ButtonComponent,
  EditArtworkDialogComponent,
  ImageViewerComponent,
  NoticeComponent,
  RaysComponent,
  StateViewComponent,
  TopBarComponent,
} from '../../../shared';

/**
 * One artwork:
 * - the active child's own: where it is in sharing (ask to share, take the request back), edit, delete,
 *   and the reaction counts once it is shared;
 * - another child's shared artwork (Explore): the predefined reactions with their counts (never who
 *   sent them), report and hide.
 * Everything comes from the API with the child's token.
 */
@Component({
  selector: 'app-artwork-details',
  imports: [
    IonContent,
    IonIcon,
    ArtworkImageComponent,
    ButtonComponent,
    NoticeComponent,
    RaysComponent,
    StateViewComponent,
    TopBarComponent,
  ],
  templateUrl: './artwork-details.page.html',
  styleUrl: './artwork-details.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ArtworkDetailsPage {
  /** Route param (`explore/:id`), bound by withComponentInputBinding. */
  readonly id = input.required<string>();

  private readonly mine = inject(MyArtworksStore);
  private readonly explore = inject(ExploreStore);
  private readonly images = inject(ArtworkImageCache);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastController);
  private readonly alerts = inject(AlertController);
  private readonly sheets = inject(ActionSheetController);
  private readonly modals = inject(ModalController);

  protected readonly reactionOptions = REACTIONS;
  protected readonly reactionById = reactionById;

  protected readonly request = resource({
    params: () => this.id(),
    loader: ({ params }) => this.load(params),
  });

  /** Live copy: edits, decisions and reactions change after the request resolves. */
  protected readonly artwork = computed<Artwork | null>(() => {
    if (!this.request.hasValue()) return null;
    const loaded = this.request.value();
    if (loaded.source === 'own') return this.mine.find(loaded.id) ?? loaded;
    // A shared artwork that answered 404 meanwhile (unpublished, removed) is gone from the store.
    return this.explore.find(loaded.id) ?? null;
  });
  protected readonly notFound = computed(() => {
    const error = this.request.error();
    if (error instanceof ArtworkError && error.code === 'not-found') return true;
    return this.request.hasValue() && !this.artwork();
  });

  protected readonly isOwn = computed(() => this.artwork()?.source === 'own');
  protected readonly backHref = computed(() => (this.isOwn() ? APP_ROUTES.me : APP_ROUTES.explore));
  protected readonly artistAvatar = computed(() => {
    const art = this.artwork();
    return art ? avatarById(art.artist.avatarId) : null;
  });
  protected readonly badge = computed(() => {
    const art = this.artwork();
    return art?.publication ? statusBadge(art) : null;
  });
  protected readonly rejectionText = computed(() => {
    const reason = this.artwork()?.publication?.rejectionReason;
    return this.artwork()?.publication?.state === 'rejected' && reason ? rejectionReasonById(reason).forChild : null;
  });
  protected readonly canRequest = computed(() => canRequestPublication(this.artwork()?.publication ?? null));
  protected readonly isPending = computed(() => this.artwork()?.publication?.state === 'pending');
  protected readonly isShared = computed(() => {
    const art = this.artwork();
    return !!art && (art.source === 'explore' || art.publication?.state === 'published');
  });
  /** Reactions with their counts (shown for anything shared; own artworks can't be reacted to). */
  protected readonly reactionCounts = computed(() => {
    const art = this.artwork();
    return REACTIONS.map((r) => ({
      ...r,
      count: art?.reactions.counts[r.id] ?? 0,
      mine: art?.reactions.mine.includes(r.id) ?? false,
    }));
  });
  protected readonly canReact = computed(() => {
    const art = this.artwork();
    return !!art && art.source === 'explore' && !art.isMine;
  });
  protected readonly busy = signal(false);

  /** The child's own artworks come from their gallery; anything else must be shared right now. */
  private async load(id: string): Promise<Artwork> {
    const own = this.mine.find(id);
    if (own) return own;
    try {
      const shared = await this.explore.details(id);
      if (!shared.isMine) return shared;
    } catch (error) {
      if (!(error instanceof ArtworkError && error.code === 'not-found')) throw error;
    }
    return this.mine.get(id);
  }

  protected async openViewer(): Promise<void> {
    const art = this.artwork();
    if (!art) return;
    let src: string;
    try {
      src = await this.images.url(art, 'image');
    } catch (error) {
      await this.toast(artworkErrorMessage(error), 'danger');
      return;
    }
    const modal = await this.modals.create({
      component: ImageViewerComponent,
      componentProps: { src, alt: art.title },
    });
    await modal.present();
  }

  // ---------- Own artwork ----------

  protected async requestPublication(): Promise<void> {
    const art = this.artwork();
    if (!art || this.busy()) return;
    const confirmed = await this.confirm(
      'نشر الرسمة في الاستكشاف',
      'سيصل طلبك إلى ولي أمرك، وبعد موافقته يراها الأطفال الآخرون باسمك المستعار وصورتك الرمزية فقط. ' +
        'تأكد أولًا: لا وجه حقيقي في الصورة، ولا اسمك الحقيقي أو اسم مدرستك أو عنوانك أو رقم هاتف.',
      'اطلب النشر',
    );
    if (!confirmed) return;
    await this.run(async () => {
      this.request.set(await this.mine.requestPublication(art.id));
      await this.toast('أرسلنا طلبك إلى ولي أمرك ✅', 'success');
    });
  }

  protected async withdrawPublication(): Promise<void> {
    const art = this.artwork();
    if (!art || this.busy()) return;
    await this.run(async () => {
      this.request.set(await this.mine.withdrawPublication(art.id));
      await this.toast('ألغيت طلب النشر، الرسمة في معرضك فقط', 'success');
    });
  }

  protected async edit(): Promise<void> {
    const art = this.artwork();
    if (!art || this.busy()) return;
    const state = art.publication?.state;
    if (state === 'published' || state === 'pending') {
      const ok = await this.confirm(
        'تعديل الرسمة',
        state === 'published'
          ? 'بعد التعديل تختفي الرسمة من الاستكشاف حتى يوافق ولي أمرك عليها مرة أخرى.'
          : 'بعد التعديل يراجع ولي أمرك الرسمة الجديدة قبل نشرها.',
        'متابعة',
      );
      if (!ok) return;
    }
    const modal = await this.modals.create({
      component: EditArtworkDialogComponent,
      componentProps: { artwork: { title: art.title, description: art.description, category: art.category } },
      cssClass: 'app-dialog',
    });
    await modal.present();
    const { data, role } = await modal.onDidDismiss<ArtworkEdit | null>();
    if (role !== 'confirm' || !data) return;
    await this.run(async () => {
      this.request.set(await this.mine.update(art.id, data));
      await this.toast('حُفظت التعديلات ✅', 'success');
    });
  }

  protected async remove(): Promise<void> {
    const art = this.artwork();
    if (!art || this.busy()) return;
    const confirmed = await this.confirm(
      'حذف الرسمة',
      `هل تريد حذف «${art.title}» نهائيًا؟ لا يمكن استرجاعها بعد الحذف.`,
      'حذف نهائيًا',
      true,
    );
    if (!confirmed) return;
    await this.run(async () => {
      await this.mine.remove(art.id);
      await this.toast(`حُذفت «${art.title}»`, 'success');
      await this.router.navigateByUrl(APP_ROUTES.me);
    });
  }

  // ---------- Shared artwork ----------

  protected async toggleReaction(id: ReactionId): Promise<void> {
    const art = this.artwork();
    if (!art || !this.canReact() || this.busy()) return;
    const on = !art.reactions.mine.includes(id);
    const reaction = reactionById(id);
    await this.run(async () => {
      await this.explore.toggleReaction(art.id, id, on);
      await this.toast(
        on ? `أرسلت تشجيعًا: ${reaction.label} ${reaction.emoji}` : `شِلت التشجيع: ${reaction.label} ${reaction.emoji}`,
        'primary',
      );
    });
  }

  /** The report menu: this artwork, or its artist. */
  protected async report(): Promise<void> {
    const art = this.artwork();
    if (!art || this.busy()) return;
    const target = await this.pick<'artwork' | 'artist'>('عن ماذا تريد الإبلاغ؟', [
      { text: 'الإبلاغ عن هذه الرسمة', icon: 'image-outline', value: 'artwork' },
      { text: 'الإبلاغ عن هذا الفنان', icon: 'person-outline', value: 'artist' },
    ]);
    if (!target) return;
    const reason = await this.pickReason(
      target === 'artwork' ? 'لماذا تريد الإبلاغ عن هذه الرسمة؟' : 'لماذا تريد الإبلاغ عن هذا الفنان؟',
    );
    if (!reason) return;
    await this.run(async () => {
      if (target === 'artwork') {
        await this.explore.report(art.id, reason);
        await this.toast('شكرًا لك! أخفينا الرسمة عنك، وسنراجعها.', 'success');
      } else {
        await this.explore.reportArtist(art.id, reason);
        await this.toast('شكرًا لك! أخفينا رسومات هذا الفنان عنك، وسنراجع البلاغ.', 'success');
      }
      await this.router.navigateByUrl(APP_ROUTES.explore);
    });
  }

  /** The hide menu: this artwork, or every artwork of its artist. */
  protected async hide(): Promise<void> {
    const art = this.artwork();
    if (!art || this.busy()) return;
    const target = await this.pick<'artwork' | 'artist'>('ماذا تريد أن تخفي؟', [
      { text: 'إخفاء هذه الرسمة', icon: 'eye-off-outline', value: 'artwork' },
      { text: 'إخفاء كل رسومات هذا الفنان', icon: 'person-remove-outline', value: 'artist' },
    ]);
    if (!target) return;
    if (target === 'artist') {
      const ok = await this.confirm(
        'إخفاء كل رسومات هذا الفنان',
        'لن ترى أي رسمة من هذا الفنان في الاستكشاف. يستطيع ولي أمرك إظهارها مرة أخرى من الإعدادات.',
        'إخفاء',
      );
      if (!ok) return;
    }
    await this.run(async () => {
      if (target === 'artwork') {
        await this.explore.hide(art.id);
        await this.toast('لن تظهر لك هذه الرسمة بعد الآن', 'success');
      } else {
        await this.explore.hideArtist(art.id);
        await this.toast('لن تظهر لك رسومات هذا الفنان بعد الآن', 'success');
      }
      await this.router.navigateByUrl(APP_ROUTES.explore);
    });
  }

  private async pickReason(header: string): Promise<ReportReasonId | null> {
    return this.pick(
      header,
      REPORT_REASONS.map((r) => ({ text: r.label, value: r.id })),
    );
  }

  private async pick<T>(header: string, options: { text: string; icon?: string; value: T }[]): Promise<T | null> {
    let picked: T | null = null;
    const sheet = await this.sheets.create({
      header,
      buttons: [
        ...options.map((o) => ({ text: o.text, icon: o.icon, handler: () => void (picked = o.value) })),
        { text: 'إلغاء', role: 'cancel', icon: 'close' },
      ],
    });
    await sheet.present();
    await sheet.onDidDismiss();
    return picked;
  }

  // ---------- helpers ----------

  private async confirm(header: string, message: string, ok: string, destructive = false): Promise<boolean> {
    const alert = await this.alerts.create({
      header,
      message,
      buttons: [
        { text: 'إلغاء', role: 'cancel' },
        { text: ok, role: destructive ? 'destructive' : 'confirm' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    return role === (destructive ? 'destructive' : 'confirm');
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await action();
    } catch (error) {
      await this.toast(artworkErrorMessage(error), 'danger');
      // A conflict means the state changed elsewhere: show what it is now.
      if (error instanceof ArtworkError && ['invalid-state', 'blocked'].includes(error.code)) {
        const art = this.artwork();
        if (art?.source === 'own') this.request.set(await this.mine.refresh(art.id).catch(() => art));
      }
    } finally {
      this.busy.set(false);
    }
  }

  private async toast(message: string, color: 'primary' | 'success' | 'danger'): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 2200, position: 'top', color });
    await toast.present();
  }
}
