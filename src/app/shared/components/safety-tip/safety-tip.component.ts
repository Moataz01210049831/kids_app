import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';

import { legalRoute } from '../../../core/constants/app-brand';
import { ChildrenStore } from '../../../core/state/children.store';

const KEY_PREFIX = 'safety.exploreTipSeen.';

/**
 * Safety reminder for a child's first visit to Explore (Google Play Families: remind children before
 * they share). Shown once per child profile on this device, until "فهمت".
 */
@Component({
  selector: 'app-safety-tip',
  imports: [RouterLink, IonIcon],
  template: `
    @if (visible()) {
      <section class="tip" aria-labelledby="safety-tip-title">
        <h2 id="safety-tip-title" class="tip__title">
          <ion-icon name="shield-checkmark-outline" aria-hidden="true" /> قبل أن تبدأ
        </h2>
        <ul class="tip__list">
          <li>شارك رسوماتك أنت فقط، بدون صور لوجوه حقيقية.</li>
          <li>لا تكتب اسمك الحقيقي أو اسم مدرستك أو عنوانك.</li>
          <li>إذا رأيت شيئًا يضايقك، اضغط «إبلاغ» وأخبر ولي أمرك.</li>
        </ul>
        <div class="tip__actions">
          <a class="tip__link" [routerLink]="guidelinesLink">إرشادات المجتمع</a>
          <button type="button" class="tip__ok" (click)="dismiss()">فهمت</button>
        </div>
      </section>
    }
  `,
  styleUrl: './safety-tip.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SafetyTipComponent {
  private readonly children = inject(ChildrenStore);
  private readonly dismissed = signal(new Set<string>());

  protected readonly guidelinesLink = legalRoute('community-guidelines');
  protected readonly visible = computed(() => {
    const id = this.children.activeChild()?.id;
    return !!id && !this.dismissed().has(id) && !readSeen(id);
  });

  protected dismiss(): void {
    const id = this.children.activeChild()?.id;
    if (!id) return;
    this.dismissed.update((set) => new Set(set).add(id));
    try {
      localStorage.setItem(KEY_PREFIX + id, '1');
    } catch {
      // Storage unavailable: hidden for this visit only.
    }
  }
}

function readSeen(childId: string): boolean {
  try {
    return localStorage.getItem(KEY_PREFIX + childId) === '1';
  } catch {
    return false;
  }
}
