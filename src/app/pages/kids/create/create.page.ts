import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { form, FormField, maxLength, required, submit, validate } from '@angular/forms/signals';
import { MatFormField, MatLabel, MatPrefix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonSpinner, ToastController } from '@ionic/angular';
import type { Subscription } from 'rxjs';

import { artworkErrorMessage } from '../../../core/artworks/artwork-error-messages';
import { ArtworkSession } from '../../../core/artworks/artwork-session';
import { prepareArtworkImage } from '../../../core/artworks/prepare-image';
import { APP_ROUTES, artworkRoute } from '../../../core/constants/app-brand';
import { ARTWORK_CATEGORIES } from '../../../core/constants/catalog';
import type { ArtworkCategoryId } from '../../../core/models';
import { PhotoPickerError, PhotoPickerService } from '../../../core/services/photo-picker.service';
import { MyArtworksStore } from '../../../core/state/my-artworks.store';
import {
  ButtonComponent,
  ChoiceChipComponent,
  FieldErrorComponent,
  LogoComponent,
  NoticeComponent,
  RaysComponent,
} from '../../../shared';

interface ArtworkDraft {
  imageUrl: string;
  title: string;
  description: string;
  category: ArtworkCategoryId | '';
}

const EMPTY_DRAFT: ArtworkDraft = { imageUrl: '', title: '', description: '', category: '' };

const PICKER_ERRORS: Record<PhotoPickerError['code'], string> = {
  'permission-denied': 'نحتاج إذنك لاستخدام الكاميرا أو الصور. اطلب من ولي أمرك تفعيله من الإعدادات.',
  unavailable: 'الكاميرا غير متاحة على هذا الجهاز. جرّب اختيار صورة من الجهاز.',
  failed: 'لم نتمكن من فتح الصورة، حاول مرة أخرى.',
};

/** What the success panel shows. */
interface SavedArtwork {
  id: string;
  title: string;
  previewUrl: string;
}

@Component({
  selector: 'app-create-artwork',
  imports: [
    RouterLink,
    IonContent,
    IonIcon,
    IonSpinner,
    MatFormField,
    MatLabel,
    MatInput,
    MatPrefix,
    FormField,
    ButtonComponent,
    ChoiceChipComponent,
    FieldErrorComponent,
    LogoComponent,
    NoticeComponent,
    RaysComponent,
  ],
  templateUrl: './create.page.html',
  styleUrl: './create.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CreateArtworkPage {
  protected readonly coloringRoute = APP_ROUTES.coloring;
  private readonly router = inject(Router);
  private readonly store = inject(MyArtworksStore);
  private readonly session = inject(ArtworkSession);
  private readonly picker = inject(PhotoPickerService);
  private readonly toasts = inject(ToastController);

  protected readonly categories = ARTWORK_CATEGORIES;

  protected readonly model = signal<ArtworkDraft>({ ...EMPTY_DRAFT });
  protected readonly form = form(this.model, (p) => {
    required(p.imageUrl, { message: 'أضف صورة رسمتك أولاً' });
    required(p.title, { message: 'اكتب اسمًا لرسمتك' });
    maxLength(p.title, 40, { message: 'اسم الرسمة 40 حرفًا على الأكثر' });
    maxLength(p.description, 200, { message: 'الوصف 200 حرف على الأكثر' });
    validate(p.category, ({ value }) => (value() ? null : { kind: 'category', message: 'اختر تصنيف الرسمة' }));
  });

  /** Which picker is busy ('camera' | 'gallery'), to show a spinner on that button. */
  protected readonly picking = signal<'camera' | 'gallery' | null>(null);
  protected readonly submitError = signal<string | null>(null);
  /** 0–100 while an upload runs, null otherwise. */
  protected readonly progress = signal<number | null>(null);
  /** Set after a successful upload: shows the "saved in your gallery" state. */
  protected readonly saved = signal<SavedArtwork | null>(null);

  private upload: Subscription | null = null;
  private finishUpload: (() => void) | null = null;
  /**
   * One id per draft: a retry of the same draft (after a dropped connection, a cancel or an error)
   * reuses it, so the server never stores the artwork twice. Any change to the draft gets a new id.
   */
  private uploadKey: { draft: string; id: string } | null = null;

  constructor() {
    // A sibling switch, a return to parent mode or a sign-out cancels the running upload.
    let scope = untracked(() => this.session.scope());
    effect(() => {
      const next = this.session.scope();
      if (next === scope) return;
      scope = next;
      untracked(() => {
        this.cancelUpload();
        this.saved.set(null);
      });
    });
    inject(DestroyRef).onDestroy(() => this.cancelUpload());
  }

  protected async pick(source: 'camera' | 'gallery'): Promise<void> {
    if (this.picking() || this.progress() !== null) return;
    this.picking.set(source);
    try {
      const url = source === 'camera' ? await this.picker.takePhoto() : await this.picker.chooseFromGallery();
      if (url) {
        this.form.imageUrl().value.set(url);
        this.form.imageUrl().markAsTouched();
      }
    } catch (error) {
      const code = error instanceof PhotoPickerError ? error.code : 'failed';
      await this.notify(PICKER_ERRORS[code], 'danger');
    } finally {
      this.picking.set(null);
    }
  }

  protected removeImage(): void {
    if (this.progress() !== null) return;
    this.form.imageUrl().value.set('');
  }

  protected selectCategory(id: ArtworkCategoryId): void {
    this.form.category().value.set(id);
    this.form.category().markAsTouched();
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.progress() !== null) return;
    this.submitError.set(null);
    await submit(this.form, async () => {
      const draft = this.model();
      const { imageUrl, title, description, category } = draft;
      if (!category) return undefined;
      this.progress.set(0);
      try {
        const image = await prepareArtworkImage(imageUrl);
        await this.send(
          {
            title: title.trim(),
            description: description.trim(),
            category,
            clientUploadId: this.uploadIdFor(draft),
            image,
          },
          imageUrl,
        );
      } catch (error) {
        this.submitError.set(
          error instanceof Error && error.message === 'image_read_failed'
            ? 'لم نتمكن من قراءة الصورة، اختر الصورة مرة أخرى.'
            : artworkErrorMessage(error),
        );
      } finally {
        this.progress.set(null);
      }
      return undefined;
    });
  }

  /** Stops the running upload. The draft (and its upload id) stays, so «حفظ» again is a safe retry. */
  protected cancelUpload(): void {
    this.upload?.unsubscribe();
    this.upload = null;
    this.finishUpload?.();
    this.finishUpload = null;
  }

  protected startOver(): void {
    this.form().reset({ ...EMPTY_DRAFT });
    this.saved.set(null);
    this.submitError.set(null);
    this.uploadKey = null;
  }

  protected goToMyArtworks(): void {
    this.router.navigateByUrl(APP_ROUTES.me);
    this.startOver();
  }

  protected openSaved(): void {
    const saved = this.saved();
    if (!saved) return;
    this.router.navigateByUrl(artworkRoute(saved.id));
    this.startOver();
  }

  private send(input: Parameters<MyArtworksStore['upload']>[0], previewUrl: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      // Resolves without a result when cancelled (the error line stays empty).
      this.finishUpload = resolve;
      this.upload = this.store.upload(input).subscribe({
        next: (event) => {
          if (event.type === 'progress') {
            // Bytes sent; the last few percent cover processing on the server.
            this.progress.set(event.total ? Math.min(95, Math.round((event.loaded / event.total) * 95)) : 0);
          } else {
            this.progress.set(100);
            this.saved.set({ id: event.artwork.id, title: event.artwork.title, previewUrl });
            this.uploadKey = null;
          }
        },
        error: (error: unknown) => {
          this.upload = null;
          this.finishUpload = null;
          reject(error);
        },
        complete: () => {
          this.upload = null;
          this.finishUpload = null;
          resolve();
        },
      });
    });
  }

  private uploadIdFor(draft: ArtworkDraft): string {
    const key = JSON.stringify([draft.imageUrl, draft.title.trim(), draft.description.trim(), draft.category]);
    if (this.uploadKey?.draft !== key) this.uploadKey = { draft: key, id: crypto.randomUUID() };
    return this.uploadKey.id;
  }

  private async notify(message: string, color: 'primary' | 'danger' = 'primary'): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 3000, position: 'top', color });
    await toast.present();
  }
}
