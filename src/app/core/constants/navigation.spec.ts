import { APP_ROUTES } from './app-brand';
import { activeNavIndex, KID_NAV, PARENT_NAV } from './navigation';

describe('activeNavIndex', () => {
  it('matches each kids tab by its own route', () => {
    KID_NAV.forEach((item, index) => expect(activeNavIndex(KID_NAV, item.link)).toBe(index));
  });

  it('keeps the parent tab active on pages below it, ignoring query and fragment', () => {
    const explore = KID_NAV.findIndex((item) => item.link === APP_ROUTES.explore);
    expect(activeNavIndex(KID_NAV, `${APP_ROUTES.explore}/abc123`)).toBe(explore);
    expect(activeNavIndex(KID_NAV, `${APP_ROUTES.explore}?sort=recent#top`)).toBe(explore);
    expect(activeNavIndex(KID_NAV, `${APP_ROUTES.explore}/`)).toBe(explore);
  });

  it('does not match a route that only shares a prefix', () => {
    expect(activeNavIndex(KID_NAV, '/kids/homework')).toBe(-1);
    expect(activeNavIndex(KID_NAV, APP_ROUTES.login)).toBe(-1);
  });

  it('works for the parent navigation too', () => {
    expect(activeNavIndex(PARENT_NAV, APP_ROUTES.approvals)).toBe(
      PARENT_NAV.findIndex((item) => item.link === APP_ROUTES.approvals),
    );
  });

  it('keeps the requested RTL order of the kids bar', () => {
    expect(KID_NAV.map((item) => item.label)).toEqual(['الرئيسية', 'أضف إبداعك', 'استكشاف', 'ملفي']);
  });
});
