import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { form, FormField, maxLength, required, submit, validate } from '@angular/forms/signals';
import { MatFormField, MatLabel, MatPrefix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { Router } from '@angular/router';
import { IonContent, IonIcon, IonSpinner, ToastController } from '@ionic/angular';

import { APP_ROUTES } from '../../../core/constants/app-brand';
import { ARTWORK_CATEGORIES } from '../../../core/constants/catalog';
import type { Artwork, ArtworkCategoryId } from '../../../core/models';
import { PhotoPickerError, PhotoPickerService } from '../../../core/services/photo-picker.service';
import { ArtworkStore } from '../../../core/state/artwork.store';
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

@Component({
  selector: 'app-create-artwork',
  imports: [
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
  private readonly router = inject(Router);
  private readonly store = inject(ArtworkStore);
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
  /** Set after a successful submit: shows the "sent for review" state. */
  protected readonly submitted = signal<Artwork | null>(null);

  protected async pick(source: 'camera' | 'gallery'): Promise<void> {
    if (this.picking()) return;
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
    this.form.imageUrl().value.set('');
  }

  protected selectCategory(id: ArtworkCategoryId): void {
    this.form.category().value.set(id);
    this.form.category().markAsTouched();
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    this.submitError.set(null);
    await submit(this.form, async () => {
      const { imageUrl, title, description, category } = this.model();
      if (!category) return undefined;
      try {
        // Always created as pending_review: hidden until a parent approves it and moderation passes.
        const artwork = await this.store.submit({ imageUrl, title, description, category });
        this.submitted.set(artwork);
      } catch {
        this.submitError.set('لم نتمكن من إرسال رسمتك، تأكد من الاتصال وحاول مرة أخرى.');
      }
      return undefined;
    });
  }

  protected startOver(): void {
    this.form().reset({ ...EMPTY_DRAFT });
    this.submitted.set(null);
  }

  protected goToMyArtworks(): void {
    this.router.navigateByUrl(APP_ROUTES.me);
    this.startOver();
  }

  private async notify(message: string, color: 'primary' | 'danger' = 'primary'): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 3000, position: 'top', color });
    await toast.present();
  }
}
