import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { inject, provideAppInitializer } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import {
  RouteReuseStrategy,
  provideRouter,
  withComponentInputBinding,
  withPreloading,
  PreloadAllModules,
} from '@angular/router';
import { IonicRouteStrategy, provideIonicAngular } from '@ionic/angular';
import { defineCustomElements as definePwaElements } from '@ionic/pwa-elements/loader';

import { AppComponent } from './app/app.component';
import { routes } from './app/app.routes';
import { authInterceptor } from './app/core/auth/auth.interceptor';
import { provideFirebase } from './app/core/firebase/firebase.providers';
import { provideRepositories } from './app/core/repositories/repository.providers';
import { SessionStore } from './app/core/state/session.store';

bootstrapApplication(AppComponent, {
  providers: [
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    provideIonicAngular(),
    provideRouter(routes, withPreloading(PreloadAllModules), withComponentInputBinding()),
    ...provideFirebase(),
    ...provideRepositories(),
    provideHttpClient(withInterceptors([authInterceptor])),
    // Restore the saved session before the first navigation, so route guards see the real state.
    provideAppInitializer(() => inject(SessionStore).restore()),
  ],
});

// Web fallback UI for @capacitor/camera (camera modal in the browser).
void definePwaElements(window);
