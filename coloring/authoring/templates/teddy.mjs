import { Template, circle, cloud, ellipse, mirror, rect } from '../lib.mjs';

/** Easy: a big teddy bear with few, large regions (young children). */
export default function teddy() {
  const t = new Template({
    id: 'teddy-bear',
    category: 'animals',
    difficulty: 'easy',
    titleAr: 'الدبدوب اللطيف',
    titleEn: 'Cuddly teddy bear',
  });
  t.r('sky', rect(0, 0, 800, 1000), '#e3f2fd');
  t.r('grass', 'M0,800 C200,760 600,760 800,800 L800,1000 L0,1000 Z', '#c5e1a5');
  t.r('sun', circle(680, 120, 62), '#ffe082');
  t.r('cloud', cloud(150, 130, 200, 76), '#ffffff');

  // Ears sit behind the head.
  const ear = circle(245, 190, 75);
  const innerEar = circle(245, 190, 40);
  t.r('ear-left', ear, '#a1887f').r('ear-right', mirror(ear), '#a1887f');
  t.r('inner-ear-left', innerEar, '#ffccbc').r('inner-ear-right', mirror(innerEar), '#ffccbc');

  t.r('body', ellipse(400, 640, 190, 200), '#a1887f');
  const arm = ellipse(215, 610, 115, 60, 62);
  t.r('arm-left', arm, '#8d6e63').r('arm-right', mirror(arm), '#8d6e63');
  t.r('belly', ellipse(400, 660, 112, 128), '#d7ccc8');
  t.r(
    'heart',
    'M400,712 C336,670 326,616 368,610 C390,607 400,624 400,636 C400,624 410,607 432,610 C474,616 464,670 400,712 Z',
    '#f48fb1',
  );
  const leg = ellipse(300, 845, 92, 72);
  const pad = ellipse(300, 856, 54, 40);
  t.r('leg-left', leg, '#8d6e63').r('leg-right', mirror(leg), '#8d6e63');
  t.r('paw-left', pad, '#ffccbc').r('paw-right', mirror(pad), '#ffccbc');

  t.r('head', circle(400, 330, 175), '#a1887f');
  t.r('muzzle', ellipse(400, 405, 88, 64), '#d7ccc8');
  t.r('nose', ellipse(400, 378, 34, 24), '#5d4037');
  t.h(ellipse(389, 371, 9, 5));

  // Happy closed eyes and a smile (lines only: nothing tiny to tap).
  const eye = 'M318,300 C330,280 356,280 368,300';
  t.d(eye).d(mirror(eye));
  t.d('M400,402 L400,428').d('M370,432 C384,450 400,444 400,428 C400,444 416,450 430,432');
  return t;
}
