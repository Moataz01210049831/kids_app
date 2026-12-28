import { Template, circle, cloud, ellipse, rect } from '../lib.mjs';

/** Easy: a friendly car with big, simple regions (young children). */
export default function car() {
  const t = new Template({
    id: 'happy-car',
    category: 'vehicles',
    difficulty: 'easy',
    titleAr: 'السيارة السعيدة',
    titleEn: 'Happy car',
  });
  t.r('sky', rect(0, 0, 800, 800), '#e1f5fe');
  t.r('road', rect(0, 800, 800, 200), '#b0bec5');
  t.r('stripe-1', rect(50, 892, 170, 36), '#fff59d')
    .r('stripe-2', rect(315, 892, 170, 36), '#fff59d')
    .r('stripe-3', rect(580, 892, 170, 36), '#fff59d');
  t.r('sun', circle(660, 150, 72), '#ffe082');
  t.r('cloud', cloud(210, 180, 230, 84), '#ffffff');

  t.r('roof', 'M220,500 C240,400 282,340 362,340 L478,340 C540,340 580,400 600,500 Z', '#e57373');
  t.r(
    'body',
    'M110,560 C110,522 140,500 182,500 L620,500 C670,500 700,530 700,580 L700,720 C700,746 684,760 660,760 L140,760 C120,760 110,746 110,720 Z',
    '#ef5350',
  );
  t.r('window-back', 'M262,488 C276,420 302,382 362,382 L390,382 L390,488 Z', '#b3e5fc');
  t.r('window-front', 'M420,382 L472,382 C522,382 546,420 560,488 L420,488 Z', '#b3e5fc');
  t.r('headlight', ellipse(672, 596, 22, 34), '#fff59d');
  t.r('taillight', ellipse(138, 596, 20, 32), '#ff8a65');
  t.r('wheel-back', circle(250, 760, 82), '#455a64').r('wheel-front', circle(560, 760, 82), '#455a64');
  t.r('hub-back', circle(250, 760, 38), '#cfd8dc').r('hub-front', circle(560, 760, 38), '#cfd8dc');
  t.h('M300,396 C318,388 336,386 352,388 C334,394 318,404 306,416 Z');

  // Door line and handles.
  t.d('M405,512 L405,690').d('M340,560 L372,560').d('M438,560 L470,560');
  return t;
}
