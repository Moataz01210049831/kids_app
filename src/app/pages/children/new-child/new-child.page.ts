import type { ElementRef } from '@angular/core';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal, viewChild } from '@angular/core';
import { form, FormField, maxLength, minLength, required, submit, validate } from '@angular/forms/signals';
import { MatFormField } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { AlertController, IonContent, IonIcon, NavController, ToastController } from '@ionic/angular';

import {
  ageFromDateOfBirth,
  dateOfBirthProblem,
  formatAge,
  MIN_BIRTH_YEAR,
  todayIso,
} from '../../../core/children/age';
import { childrenErrorMessage } from '../../../core/children/children-error-messages';
import { APP_ROUTES } from '../../../core/constants/app-brand';
import { AVATARS, DEFAULT_AVATAR, INTERESTS, avatarById } from '../../../core/constants/catalog';
import type { AvatarId, ChildProfile, InterestId } from '../../../core/models';
import { ChildrenStore } from '../../../core/state/children.store';
import {
  AvatarPickerComponent,
  BackButtonComponent,
  ButtonComponent,
  ChoiceChipComponent,
  FieldErrorComponent,
  FieldLabelComponent,
  LogoComponent,
  RaysComponent,
  StateViewComponent,
} from '../../../shared';

interface ChildFormModel {
  nickname: string;
  dateOfBirth: string;
  avatarId: AvatarId;
  interests: InterestId[];
}

const DOB_MESSAGES = {
  required: 'اختر تاريخ ميلاد طفلك',
  format: 'تاريخ الميلاد غير صحيح',
  'too-old': 'تاريخ الميلاد غير صحيح',
  future: 'تاريخ الميلاد لا يمكن أن يكون في المستقبل',
} as const;

/**
 * Creates a child profile, or edits one (`/children/:id/edit`). Only reachable with an unlocked parent
 * session; the server validates everything again and owns the data.
 */
@Component({
  selector: 'app-new-child',
  imports: [
    IonContent,
    IonIcon,
    MatFormField,
    MatInput,
    FormField,
    AvatarPickerComponent,
    BackButtonComponent,
    ButtonComponent,
    ChoiceChipComponent,
    FieldErrorComponent,
    FieldLabelComponent,
    LogoComponent,
    RaysComponent,
    StateViewComponent,
  ],
  templateUrl: './new-child.page.html',
  styleUrl: './new-child.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewChildPage {
  private readonly nav = inject(NavController);
  private readonly toasts = inject(ToastController);
  private readonly alerts = inject(AlertController);
  /** `?from=parent` when opened from the parent area (query param binding). */
  readonly from = input<string>();
  /** Route param of `/children/:id/edit`; absent when creating. */
  readonly id = input<string>();
  private readonly children = inject(ChildrenStore);
  private readonly avatarSection = viewChild.required<ElementRef<HTMLElement>>('avatarSection');

  protected readonly avatars = AVATARS;
  protected readonly interests = INTERESTS;
  protected readonly today = todayIso();
  protected readonly minDate = `${MIN_BIRTH_YEAR}-01-01`;

  protected readonly editing = computed(() => !!this.id());
  protected readonly backRoute = computed(() =>
    this.editing() || this.from() === 'parent' ? APP_ROUTES.parentChildren : APP_ROUTES.home,
  );
  /** The profile being edited (null while loading or when creating). */
  protected readonly original = signal<ChildProfile | null>(null);
  protected readonly loadState = signal<'idle' | 'loading' | 'error'>('idle');
  protected readonly loadError = signal('');
  protected readonly busy = signal(false);

  protected readonly model = signal<ChildFormModel>({
    nickname: '',
    dateOfBirth: '',
    avatarId: DEFAULT_AVATAR,
    interests: [],
  });

  protected readonly form = form(this.model, (p) => {
    required(p.nickname, { message: 'اكتب اسماً مستعاراً لطفلك' });
    minLength(p.nickname, 2, { message: 'الاسم المستعار حرفان على الأقل' });
    maxLength(p.nickname, 20, { message: 'الاسم المستعار 20 حرفاً على الأكثر' });
    validate(p.dateOfBirth, ({ value }) => {
      const problem = dateOfBirthProblem(value());
      return problem ? { kind: 'dateOfBirth', message: DOB_MESSAGES[problem] } : null;
    });
  });

  protected readonly selectedAvatar = computed(() => avatarById(this.model().avatarId));
  /** "العمر: 8 سنوات" under the date field, once the date is valid. */
  protected readonly ageText = computed(() => {
    const dob = this.model().dateOfBirth;
    if (dateOfBirthProblem(dob)) return null;
    const age = ageFromDateOfBirth(dob);
    return age === null ? null : formatAge(age);
  });

  ionViewWillEnter(): void {
    if (this.editing() && !this.original()) void this.loadProfile();
  }

  protected async loadProfile(): Promise<void> {
    const id = this.id();
    if (!id) return;
    this.loadState.set('loading');
    try {
      const child = this.children.find(id) ?? (await this.children.loadChildren()).find((c) => c.id === id);
      if (!child) throw new Error('not found');
      this.original.set(child);
      this.model.set({
        nickname: child.nickname,
        dateOfBirth: child.dateOfBirth ?? '',
        avatarId: child.avatarId,
        interests: [...child.interests],
      });
      this.loadState.set('idle');
    } catch (error) {
      this.loadError.set(
        error instanceof Error && error.message === 'not found' ? 'لم نجد ملف الطفل هذا' : childrenErrorMessage(error),
      );
      this.loadState.set('error');
    }
  }

  protected setAvatar(id: AvatarId): void {
    this.form.avatarId().value.set(id);
  }

  protected setDateOfBirth(value: string): void {
    this.form.dateOfBirth().value.set(value);
    this.form.dateOfBirth().markAsTouched();
  }

  protected isInterestSelected(id: InterestId): boolean {
    return this.model().interests.includes(id);
  }

  protected toggleInterest(id: InterestId): void {
    this.form.interests().value.update((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
    this.form.interests().markAsTouched();
  }

  /** The camera badge jumps to the avatar choices (no photo upload: children use cartoon avatars). */
  protected focusAvatars(): void {
    const section = this.avatarSection().nativeElement;
    section.scrollIntoView({ behavior: 'smooth', block: 'center' });
    section.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    await submit(this.form, async () => {
      const { nickname, dateOfBirth, avatarId, interests } = this.model();
      const input = { nickname: nickname.trim(), dateOfBirth, avatarId, interests };
      try {
        const id = this.id();
        if (id) {
          await this.children.update(id, input);
          await this.toast('تم حفظ التعديلات', 'success');
        } else {
          await this.children.add(input);
        }
      } catch (error) {
        await this.toast(childrenErrorMessage(error), 'danger');
        return undefined;
      }
      await this.nav.navigateRoot(this.backRoute());
      return undefined;
    });
  }

  /** Deactivating ends the child's sessions on every device (server-side); it can be reactivated. */
  protected async toggleActive(): Promise<void> {
    const child = this.original();
    if (!child || this.busy()) return;
    const activate = child.status !== 'active';
    if (!activate) {
      const confirmed = await this.confirm(
        'إيقاف الملف',
        `سيتوقف ملف «${child.nickname}» مؤقتًا ولن يمكن استخدامه حتى تعيد تفعيله.`,
        'إيقاف',
      );
      if (!confirmed) return;
    }
    await this.run(async () => {
      this.original.set(await this.children.setActive(child.id, activate));
      await this.toast(activate ? 'تم تفعيل الملف' : 'تم إيقاف الملف', 'success');
    });
  }

  /** Permanent: asks for explicit confirmation first. */
  protected async remove(): Promise<void> {
    const child = this.original();
    if (!child || this.busy()) return;
    const confirmed = await this.confirm(
      'حذف الملف نهائيًا',
      `سيُحذف ملف «${child.nickname}» وكل رسوماته نهائيًا ولا يمكن التراجع عن ذلك.`,
      'حذف نهائي',
    );
    if (!confirmed) return;
    await this.run(async () => {
      await this.children.remove(child.id);
      await this.toast('تم حذف الملف', 'success');
      await this.nav.navigateRoot(APP_ROUTES.parentChildren, { animationDirection: 'back' });
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await action();
    } catch (error) {
      await this.toast(childrenErrorMessage(error), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  private async confirm(header: string, message: string, confirmText: string): Promise<boolean> {
    const alert = await this.alerts.create({
      header,
      message,
      buttons: [
        { text: 'إلغاء', role: 'cancel' },
        { text: confirmText, role: 'destructive' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    return role === 'destructive';
  }

  private async toast(message: string, color: 'success' | 'danger'): Promise<void> {
    const toast = await this.toasts.create({
      message,
      duration: color === 'danger' ? 3500 : 2000,
      position: 'top',
      color,
    });
    await toast.present();
  }
}
