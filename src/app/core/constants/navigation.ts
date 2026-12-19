import { APP_ROUTES } from './app-brand';

export interface NavItem {
  label: string;
  icon: string;
  link: string;
  /** The raised round "add" button in the middle. */
  primary?: boolean;
}

/**
 * Bottom navigation of the child area, in RTL reading order (first item is on the right).
 * Challenges ('التحديات') are hidden until that feature exists, so no tab leads to an empty screen.
 */
export const KID_NAV: readonly NavItem[] = [
  { label: 'الرئيسية', icon: 'home-outline', link: APP_ROUTES.kidHome },
  { label: 'استكشاف', icon: 'compass-outline', link: APP_ROUTES.explore },
  { label: 'أضف إبداعك', icon: 'add', link: APP_ROUTES.create, primary: true },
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
