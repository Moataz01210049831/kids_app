import { Template, blob, bumps, circle, cloud, mirror, poly, pt, rect, star } from '../lib.mjs';

/** Wall top with merlons: x from a to b at height y, merlon width w, gap g, height h. */
function crenellated(a, b, y, bottom, w = 26, g = 20, h = 22) {
  let d = `M${a},${bottom} L${a},${y - h}`;
  let x = a;
  while (x + w < b - 1) {
    d += ` L${x + w},${y - h} L${x + w},${y} L${Math.min(x + w + g, b)},${y}`;
    x += w + g;
    if (x < b) d += ` L${x},${y - h}`;
  }
  d += ` L${b},${y - h} L${b},${bottom} Z`;
  return d;
}
const arch = (cx, top, w, bottom) =>
  `M${cx - w},${bottom} L${cx - w},${top + w} C${cx - w},${top - w * 0.3} ${cx + w},${top - w * 0.3} ${cx + w},${top + w} L${cx + w},${bottom} Z`;

export default function castle() {
  const t = new Template({
    id: 'rainbow-castle',
    category: 'fantasy',
    difficulty: 'medium',
    titleAr: 'قلعة قوس قزح',
    titleEn: 'Rainbow castle',
  });
  t.r('sky', rect(0, 0, 800, 1000), '#e8dcff');
  // Rainbow bands behind the castle.
  const band = (R, r) =>
    `M${400 - R},640 A${R},${R} 0 0 1 ${400 + R},640 L${400 + r},640 A${r},${r} 0 0 0 ${400 - r},640 Z`;
  [
    ['#ff8a80', 370, 336],
    ['#ffd180', 336, 302],
    ['#fff59d', 302, 268],
    ['#b9f6ca', 268, 234],
    ['#80d8ff', 234, 200],
  ].forEach(([c, R, r], i) => t.r(`rainbow-${i + 1}`, band(R, r), c));
  t.r('cloud-left', bumps(70, 630, 90, 52, 7, 0.22), '#ffffff');
  t.r('cloud-right', bumps(730, 630, 90, 52, 7, 0.22, 25), '#ffffff');
  t.r('cloud-top', cloud(640, 120, 150, 52), '#ffffff');
  [
    [120, 120, 24],
    [300, 70, 16],
    [520, 60, 20],
    [740, 300, 18],
    [60, 330, 16],
  ].forEach(([x, y, r], i) => t.r(`star-${i + 1}`, star(x, y, r, r * 0.46, i * 9), '#ffe066'));

  t.r(
    'hill',
    blob(
      [
        [-40, 800],
        [160, 752],
        [400, 742],
        [640, 752],
        [840, 800],
        [840, 1040],
        [-40, 1040],
      ],
      0.8,
    ),
    '#a5d6a7',
  );

  // Central tall tower (behind the wall).
  t.r('keep', rect(338, 380, 124, 220), '#d1c4e9');
  t.r('keep-roof', 'M318,388 Q400,410 482,388 L400,196 Z', '#9575cd');
  t.d('M400,196 L400,150');
  t.r('keep-flag', 'M400,150 L452,164 L400,180 Z', '#ff8a80');
  t.r('keep-window', arch(400, 440, 24, 500), '#fff59d');

  // Side towers with cone roofs.
  const tower = (side, x) => {
    t.r(`tower-${side}`, rect(x - 52, 470, 104, 340), '#ede7f6');
    t.r(`roof-${side}`, `M${x - 70},478 Q${x},500 ${x + 70},478 L${x},300 Z`, '#7e57c2');
    t.d(`M${x},300 L${x},256`);
    t.r(`flag-${side}`, `M${x},256 L${x + 46},269 L${x},283 Z`, '#80d8ff');
    t.r(`tower-${side}-window`, arch(x, 540, 20, 600), '#fff59d');
    t.r(`tower-${side}-window-2`, arch(x, 660, 16, 708), '#fff59d');
    t.r(`tower-${side}-band`, rect(x - 52, 620, 104, 18), '#b39ddb');
  };
  // Main wall with merlons.
  t.r('wall', crenellated(250, 550, 580, 810), '#ede7f6');
  tower('left', 220);
  tower('right', 580);

  // Gate, windows, steps.
  t.r('gate', arch(400, 664, 54, 810), '#a1887f');
  t.d('M382,700 L382,810').d('M400,684 L400,810').d('M418,700 L418,810');
  t.r('gate-knocker', circle(426, 760, 7), '#ffd54f');
  t.r('wall-window-left', arch(306, 630, 18, 676), '#fff59d');
  t.r('wall-window-right', arch(494, 630, 18, 676), '#fff59d');
  t.r(
    'heart',
    'M400,616 C392,600 368,604 372,624 C376,638 400,650 400,650 C400,650 424,638 428,624 C432,604 408,600 400,616 Z',
    '#ff80ab',
  );
  t.r(
    'road',
    blob(
      [
        [346, 810],
        [454, 810],
        [500, 880],
        [580, 960],
        [620, 1040],
        [180, 1040],
        [220, 960],
        [300, 880],
      ],
      0.6,
    ),
    '#ffe0b2',
  );
  // Bricks.
  for (const [x, y] of [
    [270, 720],
    [300, 760],
    [470, 730],
    [510, 770],
    [200, 740],
    [240, 780],
    [560, 740],
    [600, 780],
    [370, 420],
    [420, 540],
  ])
    t.d(`M${x},${y} L${x + 24},${y}`);

  // Bushes and flowers.
  t.r('bush-left', bumps(120, 820, 80, 50, 7, 0.2, 10), '#81c784').r(
    'bush-right',
    bumps(690, 820, 80, 50, 7, 0.2, 40),
    '#81c784',
  );
  const tulip = (id, x, y, c) => {
    t.r(`${id}-stem`, `M${x - 3},${y} L${x + 3},${y} L${x + 3},${y + 60} L${x - 3},${y + 60} Z`, '#4caf50');
    t.r(
      `${id}-bloom`,
      `M${x - 20},${y - 30} L${x - 10},${y - 18} L${x},${y - 34} L${x + 10},${y - 18} L${x + 20},${y - 30} C${x + 22},${y - 6} ${x + 12},${y + 4} ${x},${y + 4} C${x - 12},${y + 4} ${x - 22},${y - 6} ${x - 20},${y - 30} Z`,
      c,
    );
  };
  tulip('tulip-1', 80, 900, '#ff8a80');
  tulip('tulip-2', 150, 950, '#ba68c8');
  tulip('tulip-3', 660, 930, '#ffd54f');
  tulip('tulip-4', 730, 900, '#ff8a80');
  return t;
}
