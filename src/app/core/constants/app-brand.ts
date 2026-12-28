export const APP_BRAND = {
  name: 'عالم الإبداع',
  /** The logo colours each word differently. */
  nameParts: ['عالم', 'الإبداع'],
  tagline: 'منصة آمنة لإبداعات الأطفال',
} as const;

export const APP_ROUTES = {
  start: '/start',
  intro: '/intro',
  register: '/register',
  login: '/login',
  /** Password recovery with an emailed code (signed out). */
  forgotPassword: '/forgot-password',
  newChild: '/children/new',
  /** One-time acceptance of the current legal documents (accounts from before them, or a new version). */
  terms: '/terms',
  /** Privacy Policy, Terms of Use, Community Guidelines, Child Safety Standards (public, no sign-in). */
  legal: '/legal',
  /** After sign-in: pick which child is using the app ("من يشاهد الآن؟"). */
  home: '/profiles',
  // Child area (bottom navigation)
  kidHome: '/kids/home',
  explore: '/kids/explore',
  create: '/kids/create',
  /** عالم الألوان (template library). */
  coloring: '/kids/coloring',
  challenges: '/kids/challenges',
  me: '/kids/me',
  // Parent area (PIN protected)
  parentDashboard: '/parent/dashboard',
  parentChildren: '/parent/children',
  approvals: '/parent/approvals',
  reports: '/parent/reports',
  parentSettings: '/parent/settings',
  deleteAccount: '/parent/delete-account',
} as const;

export const editChildRoute = (id: string): string => `/children/${encodeURIComponent(id)}/edit`;

export const legalRoute = (doc: string): string => `/legal/${encodeURIComponent(doc)}`;

export const artworkRoute = (id: string): string => `${APP_ROUTES.explore}/${id}`;
