import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';

import { APP_ROUTES, legalRoute } from '../../core/constants/app-brand';
import {
  LEGAL_DOC_IDS,
  LEGAL_DOCUMENTS,
  LEGAL_EFFECTIVE_DATE,
  type LegalDocId,
} from '../../core/legal/legal-documents.generated';
import type { LegalInline } from '../../core/legal/legal.types';
import { SessionStore } from '../../core/state/session.store';
import { PageHeaderComponent } from '../../shared';

type Lang = 'ar' | 'en';

const isDocId = (value: string | undefined): value is LegalDocId =>
  !!value && (LEGAL_DOC_IDS as readonly string[]).includes(value);

/**
 * The legal documents (bundled with the app: they open offline and before signing in), rendered from
 * the generated blocks with plain bindings (no innerHTML). /legal lists them, /legal/:doc shows one.
 * Arabic first; an English version for reviewers and English-speaking parents.
 */
@Component({
  selector: 'app-legal',
  imports: [IonContent, IonIcon, NgTemplateOutlet, RouterLink, PageHeaderComponent],
  templateUrl: './legal.page.html',
  styleUrl: './legal.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LegalPage {
  private readonly session = inject(SessionStore);
  private readonly titles = inject(Title);

  /** Route parameter (component input binding); missing = the list of documents. */
  readonly doc = input<string>();

  protected readonly lang = signal<Lang>('ar');
  protected readonly docId = computed(() => {
    const doc = this.doc();
    return isDocId(doc) ? doc : null;
  });
  protected readonly document = computed(() => {
    const id = this.docId();
    return id ? LEGAL_DOCUMENTS[id][this.lang()] : null;
  });
  protected readonly index = computed(() =>
    LEGAL_DOC_IDS.map((id) => ({ id, link: legalRoute(id), title: LEGAL_DOCUMENTS[id][this.lang()].title })),
  );
  protected readonly updated = computed(() => LEGAL_EFFECTIVE_DATE[this.lang()]);
  protected readonly ui = computed(() =>
    this.lang() === 'ar'
      ? { dir: 'rtl', updated: 'آخر تحديث', index: 'الشروط والسياسات' }
      : { dir: 'ltr', updated: 'Last updated', index: 'Terms and policies' },
  );
  /** Back without history: the parent settings when signed in, otherwise the start screen. */
  protected readonly backHref = computed(() =>
    this.docId() ? APP_ROUTES.legal : this.session.isSignedIn() ? APP_ROUTES.home : APP_ROUTES.start,
  );

  constructor() {
    effect(() => this.titles.setTitle(this.document()?.title ?? this.ui().index));
  }

  protected toggleLang(): void {
    this.lang.update((lang) => (lang === 'ar' ? 'en' : 'ar'));
  }

  protected docLink(part: LegalInline & { t: 'a' }): string | null {
    return part.href.startsWith('legal:') ? legalRoute(part.href.slice(6)) : null;
  }
}
