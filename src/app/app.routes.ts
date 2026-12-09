import type { Routes } from '@angular/router';

import { guestOnlyGuard, signedInGuard } from './core/guards/auth.guards';

export const routes: Routes = [
  // The app opens on the start screen.
  { path: '', redirectTo: 'start', pathMatch: 'full' },
  {
    path: 'start',
    title: 'عالم الإبداع',
    canActivate: [guestOnlyGuard],
    loadComponent: () => import('./pages/start/start.page').then((m) => m.StartPage),
  },
  {
    path: 'register',
    title: 'إنشاء حساب ولي الأمر',
    loadComponent: () => import('./pages/auth/register/register.page').then((m) => m.RegisterPage),
  },
  {
    path: 'login',
    title: 'تسجيل الدخول',
    canActivate: [guestOnlyGuard],
    loadComponent: () => import('./pages/auth/login/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'children/new',
    title: 'إنشاء ملف الطفل',
    canActivate: [signedInGuard],
    loadComponent: () => import('./pages/children/new-child/new-child.page').then((m) => m.NewChildPage),
  },
  {
    // Home after sign-in: "من يشاهد الآن؟" (pick a child profile or the parent dashboard).
    path: 'profiles',
    title: 'من يشاهد الآن؟',
    canActivate: [signedInGuard],
    loadComponent: () => import('./pages/profiles/profiles.page').then((m) => m.ProfilesPage),
  },
  // TODO: 'forgot-password' once that screen is designed.
  { path: '**', redirectTo: '' },
];
