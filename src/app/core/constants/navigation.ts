import { APP_ROUTES } from './app-brand';

export interface NavItem {
  label: string;
  icon: string;
  link: string;
  /** Shown as the raised, curved "add" button. */
  primary?: boolean;
}

/**
 * Bottom navigation of the child area, in RTL reading order (first item is on the right).
 * Challenges are hidden until that feature exists. The `primary` item is the raised "add" button inside the bar.
 */
export const KID_NAV: readonly NavItem[] = [
  { label: 'الرئيسية', icon: 'home-outline', link: APP_ROUTES.kidHome },
  { label: 'أضف إبداعك', icon: 'add', link: APP_ROUTES.create, primary: true },
  { label: 'استكشاف', icon: 'compass-outline', link: APP_ROUTES.explore },
  { label: 'ملفي', icon: 'person-outline', link: APP_ROUTES.me },
];

/** Bottom navigation of the parent area. */
export const PARENT_NAV: readonly NavItem[] = [
  { label: 'لوحة التحكم', icon: 'grid-outline', link: APP_ROUTES.parentDashboard },
  { label: 'أطفالي', icon: 'people-outline', link: APP_ROUTES.parentChildren },
  { label: 'المراجعات', icon: 'checkmark-done-outline', link: APP_ROUTES.approvals },
  { label: 'التقارير', icon: 'bar-chart-outline', link: APP_ROUTES.reports },
  { label: 'الإعدادات', icon: 'settings-outline', link: APP_ROUTES.parentSettings },
];

/**
 * Index of the nav item that owns `url` (its own page or a page below it, e.g. an artwork under Explore),
 * or -1 when none does. Query string and fragment are ignored.
 */
export function activeNavIndex(items: readonly NavItem[], url: string): number {
  const path = url.split(/[?#]/)[0].replace(/\/+$/, '');
  return items.findIndex((item) => path === item.link || path.startsWith(`${item.link}/`));
}
