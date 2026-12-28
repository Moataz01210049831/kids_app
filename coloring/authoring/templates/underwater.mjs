import { Template, blob, circle, ellipse, mirror, pt, rect, ribbon, star } from '../lib.mjs';

export default function underwater() {
  const t = new Template({
    id: 'happy-reef',
    category: 'underwater',
    difficulty: 'medium',
    titleAr: 'الشعاب السعيدة',
    titleEn: 'Happy reef',
  });
  t.r('water', rect(0, 0, 800, 1000), '#9fe3ff');

  // Seaweed behind everything on the sand.
  const weed = (id, x, top, sway, c) => {
    const pts = [],
      w = [];
    for (let i = 0; i <= 6; i++) {
      const y = 1010 - (i * (1010 - top)) / 6;
      pts.push([x + Math.sin(i * 1.3) * sway, y]);
      w.push(16 - i * 1.8);
    }
    t.r(id, ribbon(pts, w), c);
  };
  weed('seaweed-1', 70, 600, 26, '#66bb6a');
  weed('seaweed-2', 140, 720, 20, '#81c784');
  weed('seaweed-3', 730, 640, 24, '#66bb6a');

  t.r(
    'sand',
    blob(
      [
        [-40, 860],
        [140, 830],
        [320, 856],
        [500, 836],
        [680, 820],
        [840, 840],
        [840, 1040],
        [-40, 1040],
      ],
      0.8,
    ),
    '#ffe0a3',
  );
  t.r(
    'rock-1',
    blob(
      [
        [250, 890],
        [290, 860],
        [340, 866],
        [362, 900],
        [320, 912],
      ],
      0.9,
    ),
    '#b0bec5',
  );
  t.r(
    'rock-2',
    blob(
      [
        [470, 900],
        [500, 876],
        [540, 880],
        [552, 910],
        [510, 920],
      ],
      0.9,
    ),
    '#cfd8dc',
  );

  // Coral.
  t.r(
    'coral',
    blob(
      [
        [560, 900],
        [552, 840],
        [520, 806],
        [532, 790],
        [562, 818],
        [570, 770],
        [556, 730],
        [578, 722],
        [596, 766],
        [612, 708],
        [634, 714],
        [622, 780],
        [652, 750],
        [670, 762],
        [634, 822],
        [642, 900],
      ],
      0.85,
    ),
    '#ff8a80',
  );

  // Starfish and shell on the sand.
  t.r(
    'starfish',
    blob(
      Array.from({ length: 10 }, (_, i) => pt(110, 930, i % 2 ? 24 : 54, -90 + i * 36 + 12)),
      0.55,
    ),
    '#ffb74d',
  );
  for (const [x, y] of [
    [110, 930],
    [111, 900],
    [138, 922],
    [128, 952],
    [92, 952],
    [82, 922],
  ])
    t.d(circle(x, y, 2));
  t.r('shell', 'M172,972 C168,916 268,916 264,972 C236,980 200,980 172,972 Z', '#f8bbd0');
  t.d('M218,976 L192,934').d('M218,976 L212,924').d('M218,976 L232,926').d('M218,976 L250,940');

  // Fish facing left; s = scale, dir = 1 left / -1 right.
  const fish = (id, cx, cy, s, body, fin, stripe) => {
    const P = (x, y) => [cx + (x - 400) * s, cy + (y - 430) * s];
    const B = (pts, k = 1) =>
      blob(
        pts.map(([x, y]) => P(x, y)),
        k,
      );
    t.r(
      `${id}-tail`,
      B(
        [
          [536, 430],
          [612, 356],
          [654, 350],
          [636, 430],
          [654, 510],
          [612, 504],
        ],
        0.9,
      ),
      fin,
    );
    t.r(
      `${id}-fin-top`,
      B(
        [
          [344, 342],
          [396, 268],
          [470, 276],
          [504, 356],
        ],
        0.9,
      ),
      fin,
    );
    t.r(
      `${id}-fin-bottom`,
      B(
        [
          [404, 524],
          [428, 584],
          [474, 578],
          [474, 512],
        ],
        0.9,
      ),
      fin,
    );
    t.r(
      `${id}-body`,
      B([
        [248, 432],
        [288, 360],
        [380, 324],
        [470, 338],
        [540, 388],
        [562, 432],
        [540, 474],
        [470, 522],
        [380, 536],
        [288, 502],
      ]),
      body,
    );
    t.r(`${id}-stripe-1`, ribbon([P(462, 352), P(472, 430), P(462, 510)], [13 * s, 16 * s, 13 * s]), stripe);
    t.r(`${id}-stripe-2`, ribbon([P(514, 384), P(521, 430), P(514, 478)], [9 * s, 12 * s, 9 * s]), stripe);
    t.r(
      `${id}-fin-side`,
      B(
        [
          [384, 456],
          [424, 438],
          [442, 476],
          [404, 496],
        ],
        0.9,
      ),
      fin,
    );
    t.r(`${id}-eye`, circle(...P(306, 410), 30 * s), '#ffffff');
    t.r(`${id}-pupil`, circle(...P(300, 412), 17 * s), '#3a2a4d');
    t.h(circle(...P(294, 404), 6 * s));
    t.r(`${id}-cheek`, ellipse(...P(332, 466), 16 * s, 9 * s, 0), '#ff8fab');
    const [a, b] = P(264, 470),
      [c1, c2] = P(278, 488),
      [d1, d2] = P(300, 488),
      [e1, e2] = P(312, 476);
    t.d(`M${a},${b} C${c1},${c2} ${d1},${d2} ${e1},${e2}`);
    const [g1, g2] = P(366, 380),
      [h1, h2] = P(388, 420),
      [i1, i2] = P(388, 460),
      [j1, j2] = P(366, 494);
    t.d(`M${g1},${g2} C${h1},${h2} ${i1},${i2} ${j1},${j2}`);
  };
  fish('fish', 380, 450, 1, '#ffca28', '#ff8a65', '#ffffff');
  fish('little-fish-1', 640, 650, 0.42, '#81d4fa', '#4fc3f7', '#ffffff');
  fish('little-fish-2', 160, 300, 0.38, '#ce93d8', '#ba68c8', '#ffffff');

  // Jellyfish.
  [
    [604, 206],
    [633, 214],
    [667, 214],
    [696, 206],
  ].forEach(([x, y], i) => {
    const pts = Array.from({ length: 5 }, (_, k) => [x + Math.sin(k * 1.2 + i * 2) * 7, y + k * 30]);
    t.r(`jelly-tentacle-${i + 1}`, ribbon(pts, [8, 8, 7, 6, 4]), '#f48fb1');
  });
  t.r(
    'jellyfish',
    'M590,206 C586,120 714,120 710,206 C694,220 676,206 662,218 C648,206 638,206 624,218 C612,206 600,216 590,206 Z',
    '#f8bbd0',
  );
  t.d(circle(626, 170, 4))
    .d(circle(674, 170, 4))
    .d('M640,186 C646,194 654,194 660,186');

  // Bubbles.
  for (const [x, y, r] of [
    [230, 160, 24],
    [266, 104, 17],
    [520, 250, 20],
    [420, 120, 18],
    [90, 470, 18],
  ]) {
    t.r(`bubble-${x}`, circle(x, y, r), '#e1f5fe');
    t.h(ellipse(x - r * 0.35, y - r * 0.35, r * 0.28, r * 0.16, -40));
  }
  return t;
}
