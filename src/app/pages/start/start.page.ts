import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent } from '@ionic/angular';

import { APP_ROUTES } from '../../core/constants/app-brand';
import { OnboardingStore } from '../../core/state/onboarding.store';
import { ButtonComponent, LogoComponent, TextLinkComponent } from '../../shared';

interface Star {
  top: string;
  side: string;
  size: number;
  color: string;
}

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

  protected readonly stars: Star[] = [
    { top: '9%', side: 'right: 10%', size: 22, color: '#ffc83d' },
    { top: '14%', side: 'left: 12%', size: 16, color: '#ffc83d' },
    { top: '38%', side: 'right: 6%', size: 14, color: '#7cc4ff' },
    { top: '44%', side: 'left: 7%', size: 18, color: '#ffc83d' },
    { top: '28%', side: 'left: 4%', size: 12, color: '#7cc4ff' },
  ];

  protected start(): void {
    this.router.navigateByUrl(this.onboarding.nextRoute());
  }
}
