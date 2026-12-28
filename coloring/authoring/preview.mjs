// Renders previews of the built templates with Edge headless (Playwright from the app's devDependencies):
//   out/<id>.png            blank and suggested-colour versions side by side
//   out/approval-sheet.png  every template on one page
// and prints the regions smaller than 30 template units (they need zoom to tap).
//   node coloring/authoring/preview.mjs [id-filter]
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = fileURLToPath(new URL('../templates/', import.meta.url));
const OUT = fileURLToPath(new URL('./out/', import.meta.url));
mkdirSync(OUT, { recursive: true });

const only = process.argv[2];
const files = readdirSync(ROOT, { recursive: true })
  .map((f) => String(f).replace(/\\/g, '/'))
  .filter((f) => f.endsWith('.svg') && (!only || f.includes(only)))
  .sort();
const svgs = files.map((f) => readFileSync(`${ROOT}${f}`, 'utf8'));
const attr = (s, name) => new RegExp(`${name}="([^"]+)"`).exec(s)?.[1] ?? '';
const colored = (s) => s.replace(/data-suggested="([^"]+)" d=/g, 'data-suggested="$1" fill="$1" d=');

const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1640, height: 1040 } });
  for (const svg of svgs) {
    await page.setContent(`<html><body style="margin:0;background:#eee;display:flex;gap:20px;padding:20px">
      <div style="width:800px;height:1000px;background:#fff">${svg}</div>
      <div style="width:800px;height:1000px;background:#fff">${colored(svg)}</div></body></html>`);
    await page.addStyleTag({ content: 'svg{width:800px;height:1000px;display:block}' });
    await page.screenshot({ path: `${OUT}${attr(svg, 'data-id')}.png` });

    const report = await page.evaluate(() => {
      const regions = [...document.querySelectorAll('svg')[0].querySelectorAll('#regions > path')];
      const small = regions.filter((p) => {
        const b = p.getBBox();
        return Math.min(b.width, b.height) < 30;
      });
      return { count: regions.length, small: small.map((p) => p.id) };
    });
    console.log(
      `${attr(svg, 'data-id')} (${attr(svg, 'data-difficulty')}): ${report.count} regions; small: ${report.small.join(' ') || 'none'}`,
    );
  }

  const cell = (s) =>
    `<figure><div class="card">${s}</div><figcaption>${attr(s, 'data-title-ar')} · ${attr(s, 'data-difficulty')}</figcaption></figure>`;
  const perRow = 5;
  const rows = [];
  for (let i = 0; i < svgs.length; i += perRow) {
    const group = svgs.slice(i, i + perRow);
    rows.push(`<div class="row">${group.map((s) => cell(colored(s))).join('')}</div>`);
    rows.push(`<div class="row">${group.map((s) => cell(s)).join('')}</div>`);
  }
  const sheet = await browser.newPage({ viewport: { width: 1620, height: 900 }, deviceScaleFactor: 1.4 });
  await sheet.setContent(`<html dir="rtl"><head><style>
    body{margin:0;padding:24px;background:#f3eefc;font-family:Cairo,Segoe UI,sans-serif}
    .row{display:flex;gap:18px;margin-bottom:18px}
    figure{margin:0;width:300px}
    .card{width:300px;height:375px;background:#fff;border-radius:22px;overflow:hidden;box-shadow:0 4px 14px #5b3fa033}
    svg{width:300px;height:375px;display:block}
    figcaption{text-align:center;font-weight:700;color:#4a2a8a;margin-top:6px;font-size:16px}
    </style></head><body>${rows.join('')}</body></html>`);
  await sheet.screenshot({ path: `${OUT}approval-sheet.png`, fullPage: true });
  console.log(`previews written to ${OUT}`);
} finally {
  await browser.close();
}
