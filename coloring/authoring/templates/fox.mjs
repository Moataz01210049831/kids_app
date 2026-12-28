import { Template, blob, circle, cloud, ellipse, mirror, part, pt, rect, ribbon, through } from '../lib.mjs';

export default function fox() {
  const t = new Template({
    id: 'fox-cub',
    category: 'animals',
    difficulty: 'medium',
    titleAr: 'الثعلب الصغير',
    titleEn: 'Little fox',
  });
  t.r('sky', rect(0, 0, 800, 1000), '#cdeefe');
  // Smiling sun with soft rays.
  t.r('sun', circle(675, 135, 60), '#ffd84d');
  t.d('M652,124 C656,116 664,116 668,124')
    .d('M682,124 C686,116 694,116 698,124')
    .d('M654,148 C664,162 686,162 696,148');
  t.r('cloud-1', cloud(140, 150, 170, 62), '#ffffff');
  t.r('cloud-2', cloud(455, 95, 140, 48), '#ffffff');
  t.r(
    'hill-back',
    blob(
      [
        [-40, 770],
        [120, 712],
        [300, 700],
        [470, 728],
        [640, 700],
        [840, 716],
        [840, 1040],
        [-40, 1040],
      ],
      0.8,
    ),
    '#bfe7a2',
  );
  t.r(
    'hill-front',
    blob(
      [
        [-40, 880],
        [150, 846],
        [330, 876],
        [520, 866],
        [700, 836],
        [840, 856],
        [840, 1040],
        [-40, 1040],
      ],
      0.8,
    ),
    '#8fd16b',
  );

  // Big fluffy tail behind the body; the tip shares its outline and ends in soft scallops.
  const tail = [
    [506, 748],
    [596, 770],
    [676, 726],
    [712, 640],
    [698, 556],
    [654, 512],
    [610, 524],
    [632, 578],
    [642, 640],
    [612, 690],
    [552, 708],
    [506, 704],
  ];
  t.r('tail', blob(tail), '#ff9a3c');
  t.r('tail-tip', part(tail, 3, 7, 'Q636,606 654,602 Q664,580 680,606 Q694,590 712,640'), '#fff6ea');

  // Round sitting body with haunches, front legs and paws.
  t.r(
    'body',
    blob([
      [340, 500],
      [460, 500],
      [512, 572],
      [538, 662],
      [522, 742],
      [462, 780],
      [400, 786],
      [338, 780],
      [278, 742],
      [262, 662],
      [288, 572],
    ]),
    '#ff9a3c',
  );
  const haunch = ellipse(300, 716, 54, 66, -12);
  t.r('haunch-left', haunch, '#ff8a26').r('haunch-right', mirror(haunch), '#ff8a26');
  t.r(
    'chest',
    blob(
      [
        [364, 512],
        [436, 512],
        [458, 566],
        [452, 616],
        [434, 642],
        [416, 628],
        [400, 650],
        [384, 628],
        [366, 642],
        [348, 616],
        [342, 566],
      ],
      0.9,
    ),
    '#fff6ea',
  );
  const leg = blob(
    [
      [352, 628],
      [394, 632],
      [396, 758],
      [350, 758],
    ],
    0.6,
  );
  t.r('leg-left', leg, '#ff9a3c').r('leg-right', mirror(leg), '#ff9a3c');
  const paw = blob([
    [338, 748],
    [372, 738],
    [402, 748],
    [404, 774],
    [380, 790],
    [344, 790],
    [330, 772],
  ]);
  t.r('paw-left', paw, '#5b3a2e').r('paw-right', mirror(paw), '#5b3a2e');
  t.r('back-paw-left', ellipse(266, 776, 34, 18, -6), '#5b3a2e').r(
    'back-paw-right',
    mirror(ellipse(266, 776, 34, 18, -6)),
    '#5b3a2e',
  );

  // Ears behind the head.
  const ear = blob([
    [272, 330],
    [246, 252],
    [248, 186],
    [266, 158],
    [300, 174],
    [350, 226],
    [374, 280],
  ]);
  const earIn = blob([
    [290, 300],
    [272, 244],
    [274, 202],
    [290, 192],
    [322, 228],
    [342, 276],
  ]);
  t.r('ear-left', ear, '#ff9a3c').r('ear-left-inner', earIn, '#ffd0c2');
  t.r('ear-right', mirror(ear), '#ff9a3c').r('ear-right-inner', mirror(earIn), '#ffd0c2');

  // Head; the white muzzle shares the head's lower outline exactly.
  const head = [
    [400, 252],
    [480, 264],
    [542, 302],
    [576, 358],
    [614, 422],
    [574, 442],
    [558, 476],
    [506, 512],
    [400, 536],
    [294, 512],
    [242, 476],
    [226, 442],
    [186, 422],
    [224, 358],
    [258, 302],
    [320, 264],
  ];
  t.r('head', blob(head), '#ff9a3c');
  t.r(
    'muzzle',
    part(
      head,
      4,
      12,
      'C222,420 262,414 298,398 C336,382 370,390 400,410 C430,390 464,382 502,398 C538,414 578,420 614,422',
    ),
    '#fff6ea',
  );
  t.r('cheek-left', ellipse(294, 464, 24, 13, 8), '#ffb3c1').r('cheek-right', ellipse(506, 464, 24, 13, -8), '#ffb3c1');
  t.r('eye-left', ellipse(336, 390, 32, 38), '#3a2a4d').r('eye-right', ellipse(464, 390, 32, 38), '#3a2a4d');
  t.h(circle(348, 374, 11.5))
    .h(circle(326, 404, 5))
    .h(circle(476, 374, 11.5))
    .h(circle(454, 404, 5));
  t.r(
    'nose',
    blob(
      [
        [382, 452],
        [418, 452],
        [422, 462],
        [400, 480],
        [378, 462],
      ],
      0.9,
    ),
    '#3a2a4d',
  );
  t.h(ellipse(394, 458, 7, 3.5, -10));
  t.d('M400,480 C400,494 390,502 377,498').d('M400,480 C400,494 410,502 423,498');
  t.d('M306,336 C318,326 332,322 346,324').d(mirror('M306,336 C318,326 332,322 346,324'));
  t.d('M370,752 L371,766').d('M386,754 L386,768').d(mirror('M370,752 L371,766')).d(mirror('M386,754 L386,768'));

  // Flowers.
  const flower = (id, cx, cy, s, petal, center) => {
    t.r(
      `${id}-stem`,
      ribbon(
        [
          [cx, cy + 20 * s],
          [cx - 6 * s, cy + 70 * s],
          [cx + 2 * s, cy + 134 * s],
        ],
        [5 * s, 5 * s, 6 * s],
      ),
      '#4caf50',
    );
    t.r(
      `${id}-leaf`,
      blob(
        [
          [cx - 2 * s, cy + 100 * s],
          [cx - 42 * s, cy + 76 * s],
          [cx - 62 * s, cy + 90 * s],
          [cx - 32 * s, cy + 114 * s],
        ],
        0.9,
      ),
      '#66bb6a',
    );
    for (let i = 0; i < 5; i++) {
      const a = i * 72 - 90;
      const [px, py] = pt(cx, cy, 27 * s, a);
      t.r(`${id}-petal-${i + 1}`, ellipse(px, py, 25 * s, 19 * s, a), petal);
    }
    t.r(`${id}-center`, circle(cx, cy, 16 * s), center);
  };
  flower('flower-1', 110, 800, 1, '#ff7eb6', '#ffd84d');
  flower('flower-2', 700, 862, 0.85, '#b388ff', '#ffd84d');

  // Butterfly.
  const wing = ellipse(612, 300, 40, 29, -30),
    wing2 = ellipse(617, 343, 27, 20, 32);
  t.r('wing-1', wing, '#7ec8ff')
    .r('wing-2', wing2, '#7ec8ff')
    .r('wing-3', mirror(wing, 650), '#7ec8ff')
    .r('wing-4', mirror(wing2, 650), '#7ec8ff');
  t.r('butterfly-body', ellipse(650, 322, 8, 34, 0), '#5b3a2e');
  t.d('M646,292 C640,272 632,262 622,258').d('M654,292 C660,272 668,262 678,258');

  for (const [x, y] of [
    [440, 860],
    [570, 912],
    [70, 960],
    [390, 966],
    [760, 975],
  ]) {
    t.d(`M${x},${y} C${x - 4},${y - 14} ${x - 10},${y - 22} ${x - 16},${y - 26}`)
      .d(`M${x},${y} C${x + 1},${y - 16} ${x + 2},${y - 24} ${x + 4},${y - 32}`)
      .d(`M${x},${y} C${x + 6},${y - 12} ${x + 12},${y - 18} ${x + 18},${y - 22}`);
  }
  return t;
}
