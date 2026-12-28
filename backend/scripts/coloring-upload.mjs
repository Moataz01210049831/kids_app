// Adds a coloring template (or a new version of one) through the operator API: no app build, no redeploy.
//
//   OPERATOR_API_URL=https://<host>/creativity-api/v1  OPERATOR_KEY=<key>  (environment only, never in a file)
//   npm run coloring:upload -- <file.svg> [--slug teddy-bear] [--title-ar "..."] [--title-en "..."]
//        [--category animals] [--difficulty easy] [--sort 10]   new template (missing fields: the SVG's data-*)
//        [--new-version] [--not-current]                          new version of an existing template
//        [--activate]                                             show it in the library afterwards
//        [--validate-only]                                        only check the file on the server
//
// New templates start hidden: look at the preview (operator preview route) before --activate.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const valued = new Set(['slug', 'title-ar', 'title-en', 'category', 'difficulty', 'sort']);
const file = args.find((a, i) => !a.startsWith('--') && !(i > 0 && valued.has(args[i - 1].slice(2))));

const api = (process.env.OPERATOR_API_URL ?? '').replace(/\/+$/, '');
const key = process.env.OPERATOR_KEY ?? '';
if (!file || !api || !key) {
  console.error('Usage: OPERATOR_API_URL=... OPERATOR_KEY=... npm run coloring:upload -- <file.svg> [options]');
  process.exit(2);
}
const url = new URL(api);
if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
  console.error('OPERATOR_API_URL must use https (http only for localhost).');
  process.exit(2);
}

const svg = readFileSync(file);
const headers = { 'X-Operator-Key': key };

async function send(method, path, body) {
  const res = await fetch(`${api}/operator/coloring${path}`, {
    method,
    headers: body instanceof FormData ? headers : { ...headers, 'Content-Type': 'application/json' },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { status: res.status };
  }
  if (!res.ok) {
    console.error(`${method} ${path} → ${res.status}`, JSON.stringify({ code: json.code, message: json.message }));
    if (res.status === 404 && !json.code)
      console.error('(404 without a code: wrong OPERATOR_KEY or operator routes disabled)');
    process.exit(1);
  }
  return json;
}

function form(fields) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) if (value !== undefined) data.append(name, String(value));
  data.append('svg', new Blob([svg], { type: 'image/svg+xml' }), basename(file));
  return data;
}

const report = await send('POST', '/validate', form({}));
console.log(
  'validated:',
  JSON.stringify({ regionCount: report.regionCount, warnings: report.warnings, hints: report.hints }),
);
if (flag('validate-only')) process.exit(0);

const slug = option('slug') ?? report.hints?.slug;
let result;
if (flag('new-version')) {
  if (!slug) {
    console.error('--new-version needs --slug (or data-id in the SVG)');
    process.exit(2);
  }
  result = await send(
    'POST',
    `/templates/${encodeURIComponent(slug)}/versions`,
    form({ makeCurrent: flag('not-current') ? 'false' : 'true' }),
  );
} else {
  result = await send(
    'POST',
    '/templates',
    form({
      slug: option('slug'),
      titleAr: option('title-ar'),
      titleEn: option('title-en'),
      category: option('category'),
      difficulty: option('difficulty'),
      sortOrder: option('sort'),
    }),
  );
}
console.log('saved:', JSON.stringify(result));
if (flag('activate')) {
  const active = await send('POST', `/templates/${encodeURIComponent(result.id)}/activate`);
  console.log(
    'activated:',
    JSON.stringify({ id: active.id, active: active.active, currentVersion: active.currentVersion }),
  );
}
