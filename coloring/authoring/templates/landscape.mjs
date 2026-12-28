import { Template, blob, bumps, circle, cloud, ellipse, mirror, part, poly, pt, rect, ribbon } from '../lib.mjs';

export default function landscape() {
  const t = new Template({
    id: 'valley-house',
    category: 'nature',
    difficulty: 'advanced',
    titleAr: 'بيت في الوادي',
    titleEn: 'House in the valley',
  });
  t.r('sky', rect(0, 0, 800, 1000), '#bfe6ff');
  for (let i = 0; i < 12; i++) {
    const a = i * 30;
    const c = (r, da) => pt(110, 120, r, a + da).map((v) => Math.round(v * 10) / 10);
    const [x1, y1] = c(66, 0),
      [x2, y2] = c(98, 0),
      [l1, l2] = c(80, -8),
      [r1, r2] = c(80, 8);
    t.r(`sun-ray-${i + 1}`, `M${x1},${y1} Q${l1},${l2} ${x2},${y2} Q${r1},${r2} ${x1},${y1} Z`, '#ffb74d');
  }
  t.r('sun', circle(110, 120, 56), '#ffd84d');
  t.r('cloud-1', cloud(420, 120, 200, 70), '#ffffff');
  t.r('cloud-2', cloud(670, 210, 150, 52), '#ffffff');

  // Mountains with snow caps sharing the peak outline.
  t.r(
    'mountain-back',
    'M300,720 L300,600 L420,360 Q460,312 500,360 L640,560 L700,480 Q736,440 772,480 L840,560 L840,720 L300,720 Z',
    '#9fa8da',
  );
  t.r('snow-back', 'M420,360 Q460,312 500,360 C488,394 474,378 460,396 C446,380 432,394 420,360 Z', '#ffffff');
  t.r('mountain-front', 'M-40,620 L-40,520 L120,330 Q170,278 220,330 L420,624 L420,720 L-40,720 Z', '#7986cb');
  t.r('snow-front', 'M120,330 Q170,278 220,330 C206,370 190,352 172,374 C156,354 140,368 120,330 Z', '#ffffff');

  // Rolling hills.
  t.r(
    'hill-1',
    blob(
      [
        [-40, 640],
        [140, 586],
        [330, 600],
        [520, 650],
        [700, 590],
        [840, 600],
        [840, 1040],
        [-40, 1040],
      ],
      0.8,
    ),
    '#c5e1a5',
  );
  t.r(
    'hill-2',
    blob(
      [
        [-40, 740],
        [160, 690],
        [360, 712],
        [540, 760],
        [700, 716],
        [840, 720],
        [840, 1040],
        [-40, 1040],
      ],
      0.8,
    ),
    '#9ccc65',
  );

  // River winding down to the front.
  t.r(
    'river',
    blob(
      [
        [440, 742],
        [480, 752],
        [470, 784],
        [400, 826],
        [370, 874],
        [420, 930],
        [530, 1040],
        [300, 1040],
        [262, 940],
        [272, 862],
        [340, 808],
        [404, 770],
        [412, 748],
      ],
      0.85,
    ),
    '#4fc3f7',
  );

  t.r(
    'hill-front',
    blob(
      [
        [-40, 870],
        [110, 846],
        [230, 880],
        [270, 960],
        [280, 1040],
        [-40, 1040],
      ],
      0.8,
    ),
    '#7cb342',
  );
  t.r(
    'hill-front-right',
    blob(
      [
        [840, 880],
        [700, 860],
        [580, 896],
        [520, 960],
        [500, 1040],
        [840, 1040],
      ],
      0.8,
    ),
    '#7cb342',
  );

  // House.
  t.r('chimney', rect(622, 560, 26, 52), '#a1887f');
  t.r('wall', rect(540, 630, 128, 104), '#fff3e0');
  t.r(
    'roof',
    poly([
      [522, 640],
      [604, 566],
      [686, 640],
    ]),
    '#e57373',
  );
  t.r('door', 'M586,734 L586,690 C586,670 622,670 622,690 L622,734 Z', '#8d6e63');
  t.r('window-left', rect(552, 652, 26, 26), '#ffe082');
  t.r('window-right', rect(632, 652, 26, 26), '#ffe082');
  t.r('roof-window', circle(604, 610, 13), '#ffe082');
  t.d('M565,652 L565,678').d('M552,665 L578,665').d('M645,652 L645,678').d('M632,665 L658,665').d('M614,704 L614,708');
  t.r('smoke-1', bumps(650, 520, 20, 16, 5, 0.25), '#eceff1').r(
    'smoke-2',
    bumps(672, 480, 26, 20, 5, 0.25, 30),
    '#eceff1',
  );
  t.r(
    'path',
    blob(
      [
        [586, 734],
        [622, 734],
        [640, 780],
        [610, 830],
        [560, 850],
        [520, 846],
        [560, 812],
        [596, 772],
      ],
      0.8,
    ),
    '#ffe0b2',
  );

  // Trees.
  const tree = (id, x, y, s) => {
    t.r(
      `${id}-trunk`,
      `M${x - 11 * s},${y} L${x + 11 * s},${y} L${x + 14 * s},${y + 80 * s} L${x - 14 * s},${y + 80 * s} Z`,
      '#8d6e63',
    );
    t.r(`${id}-crown`, bumps(x, y - 40 * s, 66 * s, 62 * s, 8, 0.2, 10), '#66bb6a');
    t.r(`${id}-apple-1`, circle(x - 22 * s, y - 50 * s, 9 * s), '#ef5350')
      .r(`${id}-apple-2`, circle(x + 26 * s, y - 30 * s, 9 * s), '#ef5350')
      .r(`${id}-apple-3`, circle(x + 4 * s, y - 72 * s, 9 * s), '#ef5350');
  };
  tree('tree-1', 150, 700, 1);
  tree('tree-2', 740, 660, 0.7);
  const pine = (id, x, y, s) => {
    t.r(`${id}-trunk`, rect(x - 9 * s, y, 18 * s, 34 * s), '#8d6e63');
    for (let k = 0; k < 3; k++) {
      const yy = y - k * 42 * s,
        w = (70 - k * 14) * s;
      t.r(
        `${id}-tier-${k + 1}`,
        blob(
          [
            [x - w, yy + 6 * s],
            [x, yy - 70 * s],
            [x + w, yy + 6 * s],
          ],
          0.25,
        ),
        '#43a047',
      );
    }
  };
  pine('pine', 460, 640, 0.75);

  // Flowers in the front.
  const flower = (id, cx, cy, s, petal) => {
    t.r(
      `${id}-stem`,
      ribbon(
        [
          [cx, cy + 16 * s],
          [cx - 4 * s, cy + 56 * s],
          [cx + 2 * s, cy + 96 * s],
        ],
        [4 * s, 4 * s, 5 * s],
      ),
      '#4caf50',
    );
    for (let i = 0; i < 5; i++) {
      const a = i * 72 - 90;
      const [px, py] = pt(cx, cy, 20 * s, a);
      t.r(`${id}-petal-${i + 1}`, ellipse(px, py, 19 * s, 14 * s, a), petal);
    }
    t.r(`${id}-center`, circle(cx, cy, 12 * s), '#ffd84d');
  };
  flower('flower-1', 70, 900, 1, '#f06292');
  flower('flower-2', 170, 930, 0.85, '#ba68c8');
  flower('flower-3', 640, 920, 0.9, '#ffb74d');
  flower('flower-4', 740, 900, 1, '#f06292');

  t.d('M300,250 C310,238 322,238 330,250 C338,238 350,238 360,250')
    .d('M380,290 C388,281 396,281 402,290 C408,281 416,281 424,290')
    .d('M240,300 C247,292 254,292 260,300 C266,292 273,292 280,300');
  for (const [x, y] of [
    [40, 980],
    [230, 1000],
    [560, 990],
    [780, 980],
  ]) {
    t.d(`M${x},${y} C${x - 4},${y - 14} ${x - 10},${y - 22} ${x - 16},${y - 26}`)
      .d(`M${x},${y} C${x + 1},${y - 16} ${x + 2},${y - 24} ${x + 4},${y - 32}`)
      .d(`M${x},${y} C${x + 6},${y - 12} ${x + 12},${y - 18} ${x + 18},${y - 22}`);
  }
  return t;
}
