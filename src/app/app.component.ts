import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { IonApp, IonRouterOutlet, NavController, Platform } from '@ionic/angular';

import { APP_ROUTES } from './core/constants/app-brand';
import { ParentAccessStore } from './core/state/parent-access.store';
import { registerAppIcons } from './shared';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  imports: [IonApp, IonRouterOutlet],
})
export class AppComponent {
  private readonly platform = inject(Platform);
  private readonly nav = inject(NavController);
  private readonly router = inject(Router);
  private readonly parentAccess = inject(ParentAccessStore);

  constructor() {
    registerAppIcons();
    this.handleHardwareBackButton();
  }

  /**
   * Android back button.
   * Without a `backButton` listener Capacitor walks the WebView's browser history, which led
   * from the child area back to the sign-up form. With one, Ionic handles it: the open screen
   * stack pops first (priority 0); when there is nothing to pop this fallback runs:
   * child screen → child home → "من يشاهد الآن؟" → exit the app;
   * parent screen → dashboard → "من يشاهد الآن؟" (parent mode locks again).
   */
  private handleHardwareBackButton(): void {
    if (!Capacitor.isNativePlatform()) return;

    void App.addListener('backButton', () => undefined);

    this.platform.backButton.subscribeWithPriority(-1, () => {
      const url = this.router.url.split(/[?#]/)[0];
      if (url.startsWith('/kids/') && url !== APP_ROUTES.kidHome) {
        this.nav.navigateRoot(APP_ROUTES.kidHome, { animationDirection: 'back' });
      } else if (url.startsWith('/parent/') && url !== APP_ROUTES.parentDashboard) {
        this.nav.navigateRoot(APP_ROUTES.parentDashboard, { animationDirection: 'back' });
      } else if (url === APP_ROUTES.parentDashboard) {
        this.parentAccess.lock();
        this.nav.navigateRoot(APP_ROUTES.home, { animationDirection: 'back' });
      } else if (url === APP_ROUTES.kidHome) {
        this.nav.navigateRoot(APP_ROUTES.home, { animationDirection: 'back' });
      } else {
        void App.exitApp();
      }
    });
  }
}
