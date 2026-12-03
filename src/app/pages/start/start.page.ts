import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent } from '@ionic/angular';

import { APP_ROUTES } from '../../core/constants/app-brand';
import { OnboardingStore } from '../../core/state/onboarding.store';
import { ButtonComponent, LogoComponent, TextLinkComponent } from '../../shared';

interface IntroSlide {
  title: string;
  text: string;
}

interface Decoration {
  x: number; // cqw from the left edge
  y: number; // cqw from the top
  size: number; // cqw
}

const SWIPE_THRESHOLD_PX = 40;

@Component({
  selector: 'app-start',
  imports: [IonContent, ButtonComponent, LogoComponent, TextLinkComponent],
  templateUrl: './start.page.html',
  styleUrl: './start.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StartPage {
  private readonly router = inject(Router);
  private readonly onboarding = inject(OnboardingStore);

  protected readonly loginRoute = APP_ROUTES.login;

  protected readonly slides: readonly IntroSlide[] = [
    {
      title: 'شارك إبداعك مع العالم',
      text: 'ارفع رسوماتك، اكتب قصصك، وتفاعل مع أصدقاء يشاركونك الشغف والإبداع',
    },
    {
      title: 'تحديات ممتعة كل أسبوع',
      text: 'شارك في تحديات الرسم والقصص، واجمع النقاط والشارات المميزة',
    },
    {
      title: 'مساحة آمنة بإشراف الأهل',
      text: 'يراجع ولي الأمر كل إبداع قبل نشره، ليبقى عالمك آمناً وممتعاً',
    },
  ];

  protected readonly activeIndex = signal(0);
  protected readonly activeSlide = computed(() => this.slides[this.activeIndex()]);

  // Decorations that sit on the sky (the rest is part of the artwork).
  protected readonly clouds: Decoration[] = [
    { x: -6, y: 15, size: 10 },
    { x: 80, y: 21, size: 9 },
    { x: -8, y: 40, size: 5.5 },
  ];
  protected readonly stars: Decoration[] = [
    { x: 6, y: 29, size: 6 },
    { x: 89, y: 35, size: 5.5 },
  ];
  protected readonly sparkles: Decoration[] = [
    { x: 14, y: 40, size: 3 },
    { x: 85, y: 43, size: 3 },
  ];

  private touchStartX: number | null = null;

  protected goTo(index: number): void {
    const last = this.slides.length - 1;
    this.activeIndex.set(Math.min(Math.max(index, 0), last));
  }

  protected onTouchStart(event: TouchEvent): void {
    this.touchStartX = event.changedTouches[0]?.clientX ?? null;
  }

  protected onTouchEnd(event: TouchEvent): void {
    const endX = event.changedTouches[0]?.clientX;
    if (this.touchStartX === null || endX === undefined) return;
    const dx = endX - this.touchStartX;
    this.touchStartX = null;
    if (Math.abs(dx) < SWIPE_THRESHOLD_PX) return;
    // RTL: swiping right moves to the next slide.
    this.goTo(this.activeIndex() + (dx > 0 ? 1 : -1));
  }

  protected start(): void {
    this.finishIntro();
  }

  protected skip(): void {
    this.finishIntro();
  }

  private finishIntro(): void {
    this.onboarding.markIntroSeen();
    this.router.navigateByUrl(APP_ROUTES.register);
  }
}
