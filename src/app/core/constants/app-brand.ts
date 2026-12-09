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
  /** After sign-in: pick which child is using the app ("من يشاهد الآن؟"). */
  home: '/profiles',
} as const;
