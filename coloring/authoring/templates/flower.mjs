import { Template, circle, cloud, ellipse, mirror, pt, rect } from '../lib.mjs';

/** Easy: a smiling flower in a pot, with large petals (young children). */
export default function flower() {
  const t = new Template({
    id: 'smiling-flower',
    category: 'nature',
    difficulty: 'easy',
    titleAr: 'الزهرة المبتسمة',
    titleEn: 'Smiling flower',
  });
  t.r('wall', rect(0, 0, 800, 860), '#fff8e1');
  t.r('table', rect(0, 860, 800, 140), '#d7ccc8');
  t.r('cloud-left', cloud(130, 140, 180, 70), '#e3f2fd');
  t.r('cloud-right', cloud(670, 230, 170, 64), '#e3f2fd');

  t.r('stem', 'M380,690 L380,420 L420,420 L420,690 Z', '#81c784');
  const leaf = 'M392,610 C332,548 244,546 196,566 C238,630 330,652 392,610 Z';
  t.r('leaf-left', leaf, '#66bb6a').r('leaf-right', mirror(leaf).replace(/^M/, 'M'), '#66bb6a');

  t.r('pot', 'M262,700 L538,700 L508,900 L292,900 Z', '#ff8a65');
  t.r('pot-rim', 'M236,656 L564,656 L564,724 L236,724 Z', '#ff7043');

  for (let i = 0; i < 8; i++) {
    const a = i * 45 - 90;
    const [x, y] = pt(400, 300, 128, a);
    t.r(`petal-${i + 1}`, ellipse(x, y, 76, 44, a), i % 2 ? '#ffb74d' : '#ffd54f');
  }
  t.r('center', circle(400, 300, 88), '#ffcc80');

  // Face on the flower's center.
  const eye = 'M350,290 C360,272 380,272 388,290';
  t.d(eye).d(mirror(eye));
  t.d('M354,326 C378,356 422,356 446,326');
  return t;
}
