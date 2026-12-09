import type { Routes } from '@angular/router';

import { activeChildGuard, guestOnlyGuard, signedInGuard } from './core/guards/auth.guards';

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
  {
    // Child area: bottom navigation + its own stack of screens.
    path: 'kids',
    canActivate: [activeChildGuard],
    loadComponent: () => import('./pages/kids/shell/kids-shell.page').then((m) => m.KidsShellPage),
    children: [
      { path: '', redirectTo: 'home', pathMatch: 'full' },
      {
        path: 'home',
        title: 'الرئيسية',
        loadComponent: () => import('./pages/kids/home/home.page').then((m) => m.HomePage),
      },
      {
        path: 'explore',
        title: 'استكشاف الإبداعات',
        loadComponent: () => import('./pages/kids/explore/explore.page').then((m) => m.ExplorePage),
      },
      {
        path: 'explore/:id',
        title: 'تفاصيل الرسمة',
        loadComponent: () =>
          import('./pages/kids/artwork-details/artwork-details.page').then((m) => m.ArtworkDetailsPage),
      },
      {
        path: 'create',
        title: 'أضف إبداعك',
        loadComponent: () => import('./pages/kids/create/create.page').then((m) => m.CreateArtworkPage),
      },
      {
        path: 'challenges',
        title: 'التحديات',
        loadComponent: () => import('./pages/kids/challenges/challenges.page').then((m) => m.ChallengesPage),
      },
      {
        path: 'me',
        title: 'ملفي',
        loadComponent: () => import('./pages/kids/me/me.page').then((m) => m.MePage),
      },
    ],
  },
  // TODO: 'forgot-password' once that screen is designed.
  { path: '**', redirectTo: '' },
];
