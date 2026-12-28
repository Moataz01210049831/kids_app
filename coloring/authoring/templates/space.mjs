import { Template, blob, bumps, circle, ellipse, part, pt, puff, rect, ribbon, rotate, star } from '../lib.mjs';

export default function space() {
  const t = new Template({
    id: 'rocket-adventure',
    category: 'space',
    difficulty: 'medium',
    titleAr: 'رحلة الصاروخ',
    titleEn: 'Rocket adventure',
  });
  t.r('space', rect(0, 0, 800, 1000), '#2f2a72');

  // Ringed planet (ring passes behind, then in front).
  const P = (d) => rotate(d, 0, 0, -18, 180, 250);
  t.r('ring-back', P('M-160,0 A160,40 0 0 1 160,0 L124,0 A124,24 0 0 0 -124,0 Z'), '#ffcc80');
  t.r('planet', P('M-92,0 A92,92 0 1 0 92,0 A92,92 0 1 0 -92,0 Z'), '#ff8a65');
  t.r(
    'planet-band',
    P('M-86,-32 C-40,-16 40,-16 86,-32 A92,92 0 0 1 90,20 C40,36 -40,36 -90,20 A92,92 0 0 1 -86,-32 Z'),
    '#ffab91',
  );
  t.r('ring-front', P('M-160,0 A160,40 0 0 0 160,0 L124,0 A124,24 0 0 1 -124,0 Z'), '#ffcc80');
  t.h(P('M-60,-58 C-50,-68 -36,-74 -22,-76 C-34,-70 -46,-62 -54,-50 Z'));

  // Moon with craters.
  t.r('moon', circle(655, 165, 66), '#fff3b0');
  t.r('crater-1', circle(630, 140, 15), '#f3e08a')
    .r('crater-2', circle(680, 190, 20), '#f3e08a')
    .r('crater-3', circle(690, 128, 9), '#f3e08a');

  // Stars.
  const stars = [
    [400, 90, 26],
    [560, 320, 18],
    [740, 420, 24],
    [300, 420, 18],
    [730, 690, 18],
    [470, 950, 20],
    [60, 110, 18],
    [540, 905, 22],
    [330, 330, 18],
  ];
  stars.forEach(([x, y, r], i) => t.r(`star-${i + 1}`, star(x, y, r, r * 0.46, i * 11), '#ffe66d'));
  for (const [x, y] of [
    [230, 80],
    [520, 200],
    [760, 560],
    [40, 640],
    [640, 560],
    [560, 760],
    [250, 960],
    [760, 820],
  ]) {
    t.d(`M${x - 7},${y} L${x + 7},${y}`).d(`M${x},${y - 7} L${x},${y + 7}`);
  }

  // Little planet bottom-left.
  t.r('small-planet', circle(690, 870, 62), '#80deea');
  t.r('small-planet-spot-1', ellipse(670, 850, 18, 12, -20), '#4dd0e1').r(
    'small-planet-spot-2',
    circle(715, 898, 12),
    '#4dd0e1',
  );

  // Smoke puffs behind the rocket.
  t.r('smoke-3', bumps(150, 905, 56, 48, 6, 0.24), '#e0e0f8');
  t.r('smoke-2', bumps(226, 852, 62, 52, 6, 0.24, 20), '#ececfc');
  t.r('smoke-1', bumps(292, 790, 52, 44, 6, 0.24, 10), '#f6f6ff');

  // The rocket, drawn upright then tilted.
  const R = (d) => rotate(d, 400, 560, 32, 40, -20);
  t.r('flame-outer', R('M356,706 C344,770 372,826 400,872 C428,826 456,770 444,706 Z'), '#ff7043');
  t.r('flame-inner', R('M378,706 C372,750 386,790 400,818 C414,790 428,750 422,706 Z'), '#ffd54f');
  t.r('fin-left', R('M314,552 C266,574 238,630 240,712 C268,700 296,688 316,676 Z'), '#ef5350');
  t.r('fin-right', R('M486,552 C534,574 562,630 560,712 C532,700 504,688 484,676 Z'), '#ef5350');
  t.r('nozzle', R('M348,676 L452,676 L440,710 L360,710 Z'), '#90a4ae');
  const body = [
    [400, 252],
    [462, 300],
    [494, 384],
    [496, 480],
    [494, 600],
    [482, 662],
    [450, 680],
    [350, 680],
    [318, 662],
    [306, 600],
    [304, 480],
    [306, 384],
    [338, 300],
  ];
  t.r('rocket-body', R(blob(body)), '#f5f5f5');
  t.r('nose-cone', R(part(body, 11, 2, 'C454,406 346,406 306,384')), '#ef5350');
  t.r('band', R('M305,586 C360,600 440,600 495,586 L493,622 C440,636 360,636 307,622 Z'), '#42a5f5');
  t.r('window-frame', R(circle(400, 478, 64)), '#90a4ae');
  t.r('window', R(circle(400, 478, 46)), '#81d4fa');
  t.h(R('M370,460 C376,444 390,436 404,434 C392,444 384,454 380,468 Z'));
  t.r('porthole-1', R(circle(400, 560, 13)), '#81d4fa');

  // Shooting star.
  t.r(
    'comet-tail',
    ribbon(
      [
        [150, 596],
        [110, 566],
        [66, 548],
        [14, 542],
      ],
      [15, 11, 7, 2],
    ),
    '#b39ddb',
  );
  t.r('comet', star(156, 600, 26, 12, -10), '#ffe66d');
  return t;
}
