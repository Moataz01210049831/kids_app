import type { Routes } from '@angular/router';

import { KID_NAV, PARENT_NAV } from './core/constants/navigation';
import { activeChildGuard, guestOnlyGuard, parentGuard, signedInGuard, termsGuard } from './core/guards/auth.guards';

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
    path: 'forgot-password',
    title: 'نسيت كلمة المرور',
    canActivate: [guestOnlyGuard],
    loadComponent: () => import('./pages/auth/forgot-password/forgot-password.page').then((m) => m.ForgotPasswordPage),
  },
  {
    // Legal documents: public (also before signing in), work offline.
    path: 'legal',
    title: 'الشروط والسياسات',
    loadComponent: () => import('./pages/legal/legal.page').then((m) => m.LegalPage),
  },
  {
    path: 'legal/:doc',
    loadComponent: () => import('./pages/legal/legal.page').then((m) => m.LegalPage),
  },
  {
    // Accounts from before the legal documents (or a new version) accept them once.
    path: 'terms',
    title: 'تحديث الشروط والسياسات',
    canActivate: [termsGuard],
    loadComponent: () => import('./pages/legal/terms-accept/terms-accept.page').then((m) => m.TermsAcceptPage),
  },
  {
    // Creating and editing profiles needs an unlocked parent session (enforced by the server too).
    path: 'children/new',
    title: 'إنشاء ملف الطفل',
    canActivate: [parentGuard],
    loadComponent: () => import('./pages/children/new-child/new-child.page').then((m) => m.NewChildPage),
  },
  {
    path: 'children/:id/edit',
    title: 'تعديل ملف الطفل',
    canActivate: [parentGuard],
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
    data: { navItems: KID_NAV },
    loadComponent: () => import('./shared/layouts/nav-shell.component').then((m) => m.NavShellComponent),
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
        // عالم الألوان: the template library and the child's drafts.
        path: 'coloring',
        title: 'عالم الألوان',
        loadComponent: () => import('./coloring/pages/coloring-world.page').then((m) => m.ColoringWorldPage),
      },
      {
        path: 'create',
        title: 'أضف إبداعك',
        loadComponent: () => import('./pages/kids/create/create.page').then((m) => m.CreateArtworkPage),
      },
      // 'challenges' is hidden until that feature exists (pages/kids/challenges is a placeholder).
      {
        path: 'me',
        title: 'ملفي',
        loadComponent: () => import('./pages/kids/me/me.page').then((m) => m.MePage),
      },
    ],
  },
  {
    // The coloring editor is full screen (no bottom navigation). Child mode only, like the library.
    path: 'coloring/:slug/:version',
    title: 'عالم الألوان',
    canActivate: [activeChildGuard],
    loadComponent: () => import('./coloring/pages/coloring-editor.page').then((m) => m.ColoringEditorPage),
  },
  {
    // Parent area: parent mode, unlocked with the account password (server-enforced), own bottom navigation.
    path: 'parent',
    canActivate: [parentGuard],
    canActivateChild: [parentGuard],
    data: { navItems: PARENT_NAV },
    loadComponent: () => import('./shared/layouts/nav-shell.component').then((m) => m.NavShellComponent),
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      {
        path: 'dashboard',
        title: 'لوحة ولي الأمر',
        loadComponent: () => import('./pages/parent/dashboard/dashboard.page').then((m) => m.ParentDashboardPage),
      },
      {
        path: 'children',
        title: 'أطفالي',
        loadComponent: () => import('./pages/parent/children/parent-children.page').then((m) => m.ParentChildrenPage),
      },
      {
        path: 'approvals',
        title: 'مراجعة الإبداعات',
        loadComponent: () => import('./pages/parent/approvals/approvals.page').then((m) => m.ApprovalsPage),
      },
      {
        path: 'reports',
        title: 'تقرير النشاط',
        loadComponent: () => import('./pages/parent/reports/reports.page').then((m) => m.ReportsPage),
      },
      {
        path: 'settings',
        title: 'الإعدادات',
        loadComponent: () => import('./pages/parent/settings/parent-settings.page').then((m) => m.ParentSettingsPage),
      },
      {
        path: 'delete-account',
        title: 'حذف الحساب',
        loadComponent: () =>
          import('./pages/parent/delete-account/delete-account.page').then((m) => m.DeleteAccountPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
