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
  newChild: '/children/new',
  home: '/tabs/tab1',
} as const;
