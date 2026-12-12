import type { ElementRef } from '@angular/core';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal, viewChild } from '@angular/core';
import { form, FormField, maxLength, required, submit, validate } from '@angular/forms/signals';
import { MatOption } from '@angular/material/core';
import { MatFormField, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatSelect } from '@angular/material/select';
import { IonContent, IonIcon, NavController } from '@ionic/angular';

import { APP_ROUTES } from '../../../core/constants/app-brand';
import { AGE_GROUPS, AVATARS, DEFAULT_AVATAR, INTERESTS, avatarById } from '../../../core/constants/catalog';
import type { AgeGroupId, AvatarId, InterestId } from '../../../core/models';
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
} from '../../../shared';

interface NewChildModel {
  nickname: string;
  ageGroup: AgeGroupId | '';
  avatarId: AvatarId;
  interests: InterestId[];
}

@Component({
  selector: 'app-new-child',
  imports: [
    IonContent,
    IonIcon,
    MatFormField,
    MatInput,
    MatSelect,
    MatOption,
    MatSuffix,
    FormField,
    AvatarPickerComponent,
    BackButtonComponent,
    ButtonComponent,
    ChoiceChipComponent,
    FieldErrorComponent,
    FieldLabelComponent,
    LogoComponent,
    RaysComponent,
  ],
  templateUrl: './new-child.page.html',
  styleUrl: './new-child.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewChildPage {
  private readonly nav = inject(NavController);
  /** `?from=parent` when opened from the parent area (query param binding). */
  readonly from = input<string>();
  private readonly children = inject(ChildrenStore);
  private readonly avatarSection = viewChild.required<ElementRef<HTMLElement>>('avatarSection');

  protected readonly avatars = AVATARS;
  protected readonly interests = INTERESTS;
  protected readonly ageGroups = AGE_GROUPS;
  protected readonly registerRoute = APP_ROUTES.register;

  protected readonly model = signal<NewChildModel>({
    nickname: '',
    ageGroup: '',
    avatarId: DEFAULT_AVATAR,
    interests: [],
  });

  protected readonly form = form(this.model, (p) => {
    required(p.nickname, { message: 'اكتب اسماً مستعاراً لطفلك' });
    maxLength(p.nickname, 20, { message: 'الاسم المستعار 20 حرفاً على الأكثر' });
    required(p.ageGroup, { message: 'اختر الفئة العمرية' });
    validate(p.interests, ({ value }) =>
      value().length > 0 ? null : { kind: 'interests', message: 'اختر اهتماماً واحداً على الأقل' },
    );
  });

  protected readonly selectedAvatar = computed(() => avatarById(this.model().avatarId));

  protected setAvatar(id: AvatarId): void {
    this.form.avatarId().value.set(id);
  }

  protected setAgeGroup(id: AgeGroupId): void {
    this.form.ageGroup().value.set(id);
    this.form.ageGroup().markAsTouched();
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
    await submit(this.form, async () => {
      const { nickname, ageGroup, avatarId, interests } = this.model();
      if (!ageGroup) return undefined;
      await this.children.add({ nickname, ageGroup, avatarId, interests });
      await this.nav.navigateRoot(this.from() === 'parent' ? APP_ROUTES.parentChildren : APP_ROUTES.home);
      return undefined;
    });
  }
}
