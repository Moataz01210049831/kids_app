#!/usr/bin/env node
/**
 * One source for the legal documents (legal/<lang>/<doc>.md + legal/legal.config.json), three outputs:
 *
 *   1. src/app/core/legal/legal-documents.generated.ts   in-app pages (route /legal/:doc), offline
 *   2. backend/src/legal/terms-version.generated.ts      the version the server asks users to accept
 *   3. legal/site/**                                     static pages to upload to public_html
 *                                                        (Privacy Policy URL for Google Play)
 *
 *   npm run legal:build    regenerate after editing a document (bump "version" for important changes:
 *                          every parent then accepts the new version once)
 *   npm run legal:check    fails if an output is out of date (part of npm run lint)
 *
 * Markdown subset only: "# title", "## heading", paragraphs, "- " lists, **bold** and links whose
 * target is legal:<doc>, mailto: or https:. Anything else fails the build, so the app never needs
 * innerHTML and the pages contain no markup that was not escaped.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as prettier from 'prettier';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const legalDir = path.join(root, 'legal');
const config = JSON.parse(readFileSync(path.join(legalDir, 'legal.config.json'), 'utf8'));
const LANGS = ['ar', 'en'];
const check = process.argv.includes('--check');

const fail = (message) => {
  console.error(`build-legal: ${message}`);
  process.exit(1);
};

if (!/^\d{4}-\d{2}-\d{2}$/.test(config.version)) fail('version must look like YYYY-MM-DD');

// ---------- parsing ----------

function substitute(text, lang, where) {
  return text.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const value = config[key];
    if (value === undefined) fail(`${where}: unknown placeholder {{${key}}}`);
    return typeof value === 'object' ? value[lang] : String(value);
  });
}

/** Inline text → [{ t: 'text' | 'b' | 'a', v, href? }]. */
function parseInline(text, where) {
  const out = [];
  const pattern = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) out.push({ t: 'text', v: text.slice(last, match.index) });
    if (match[1] !== undefined) {
      out.push({ t: 'b', v: match[1] });
    } else {
      const href = match[3];
      const doc = href.startsWith('legal:') ? href.slice(6) : null;
      if (doc !== null && !config.documents.includes(doc)) fail(`${where}: unknown document link ${href}`);
      if (doc === null && !/^(mailto:[^\s<>"]+@[^\s<>"]+|https:\/\/[^\s<>"]+)$/.test(href)) {
        fail(`${where}: link target not allowed: ${href}`);
      }
      out.push({ t: 'a', v: match[2], href });
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push({ t: 'text', v: text.slice(last) });
  for (const part of out) {
    if (/[<>*[\]`]/.test(part.v)) fail(`${where}: unsupported markup in "${part.v}"`);
  }
  return out;
}

function parseDocument(doc, lang) {
  const file = path.join(legalDir, lang, `${doc}.md`);
  if (!existsSync(file)) fail(`missing ${path.relative(root, file)}`);
  const where = path.relative(root, file);
  const lines = substitute(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), lang, where).split('\n');
  let title = null;
  const blocks = [];
  let paragraph = [];
  let list = null;
  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'p', content: parseInline(paragraph.join(' '), where) });
    paragraph = [];
    if (list) blocks.push({ type: 'ul', items: list });
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flush();
    } else if (line.startsWith('# ')) {
      if (title !== null) fail(`${where}: only one "# " title is allowed`);
      title = line.slice(2).trim();
    } else if (line.startsWith('## ')) {
      flush();
      blocks.push({ type: 'h2', text: line.slice(3).trim() });
    } else if (line.startsWith('- ')) {
      if (paragraph.length) flush();
      list ??= [];
      list.push(parseInline(line.slice(2).trim(), where));
    } else if (/^(#|>|\d+\.|```|\|)/.test(line)) {
      fail(`${where}: unsupported markdown: ${line}`);
    } else {
      if (list) flush();
      paragraph.push(line);
    }
  }
  flush();
  if (!title) fail(`${where}: the document needs a "# " title`);
  return { title, blocks };
}

const documents = Object.fromEntries(
  config.documents.map((doc) => [doc, Object.fromEntries(LANGS.map((lang) => [lang, parseDocument(doc, lang)]))]),
);

// ---------- outputs ----------

async function format(source, filepath) {
  const options = (await prettier.resolveConfig(filepath)) ?? {};
  return prettier.format(source, { ...options, filepath });
}

function appModule() {
  const ids = config.documents.map((d) => `'${d}'`).join(' | ');
  return `// Generated by scripts/build-legal.mjs from legal/ (npm run legal:build). Do not edit by hand.
import type { LegalDocument } from './legal.types';

export type LegalDocId = ${ids};

/** The version a parent accepts (the server checks the same value). */
export const LEGAL_VERSION = '${config.version}';

export const LEGAL_EFFECTIVE_DATE = ${JSON.stringify(config.effectiveDate)};

export const LEGAL_DOC_IDS: readonly LegalDocId[] = [${ids.split(' | ').join(', ')}];

export const LEGAL_DOCUMENTS: Record<LegalDocId, Record<'ar' | 'en', LegalDocument>> = ${JSON.stringify(documents)};
`;
}

function backendModule() {
  return `// Generated by scripts/build-legal.mjs from legal/legal.config.json. Do not edit by hand.
export const TERMS_VERSION = '${config.version}';
`;
}

const escapeHtml = (value) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inlineHtml(parts) {
  return parts
    .map((part) => {
      if (part.t === 'b') return `<strong>${escapeHtml(part.v)}</strong>`;
      if (part.t === 'a') {
        const href = part.href.startsWith('legal:') ? `${part.href.slice(6)}.html` : part.href;
        return `<a href="${escapeHtml(href)}">${escapeHtml(part.v)}</a>`;
      }
      return escapeHtml(part.v);
    })
    .join('');
}

const UI = {
  ar: { dir: 'rtl', updated: 'آخر تحديث', other: 'English', otherHref: (doc) => `en/${doc}.html`, all: 'كل السياسات' },
  en: { dir: 'ltr', updated: 'Last updated', other: 'العربية', otherHref: (doc) => `../${doc}.html`, all: 'All policies' },
};

const STYLE = `
  :root { color-scheme: light; --ink: #2b2250; --muted: #6b6390; --brand: #7b4fd6; --soft: #f4effd; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 16px/1.75 system-ui, -apple-system, "Segoe UI", Tahoma, Arial, sans-serif; color: var(--ink); background: #fbf9ff; }
  main { max-width: 760px; margin: 0 auto; padding: 24px 20px 64px; }
  header { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 8px; font-size: 14px; }
  header a { color: var(--brand); }
  h1 { font-size: 28px; line-height: 1.3; margin: 16px 0 4px; }
  h2 { font-size: 20px; margin: 32px 0 8px; padding: 6px 12px; background: var(--soft); border-radius: 10px; }
  .updated { color: var(--muted); font-size: 14px; margin: 0 0 24px; }
  a { color: var(--brand); }
  ul { padding-inline-start: 22px; }
  li { margin: 4px 0; }
  nav ul { list-style: none; padding: 0; }
  nav li a { display: block; padding: 12px 16px; margin: 8px 0; background: #fff; border: 1px solid #e6defa; border-radius: 12px; text-decoration: none; font-weight: 600; }
`;

function page({ lang, title, body, otherHref, otherLabel, allHref }) {
  const ui = UI[lang];
  const appName = config.appName[lang];
  return `<!doctype html>
<html lang="${lang}" dir="${ui.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)} | ${escapeHtml(appName)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<header><a href="${allHref}">${escapeHtml(appName)} · ${ui.all}</a><a href="${otherHref}" lang="${lang === 'ar' ? 'en' : 'ar'}">${otherLabel}</a></header>
${body}
</main>
</body>
</html>
`;
}

function documentPage(doc, lang) {
  const { title, blocks } = documents[doc][lang];
  const ui = UI[lang];
  const body = [
    `<h1>${escapeHtml(title)}</h1>`,
    `<p class="updated">${ui.updated}: ${escapeHtml(config.effectiveDate[lang])}</p>`,
    ...blocks.map((block) => {
      if (block.type === 'h2') return `<h2>${escapeHtml(block.text)}</h2>`;
      if (block.type === 'p') return `<p>${inlineHtml(block.content)}</p>`;
      return `<ul>${block.items.map((item) => `<li>${inlineHtml(item)}</li>`).join('')}</ul>`;
    }),
  ].join('\n');
  return page({ lang, title, body, otherHref: ui.otherHref(doc), otherLabel: ui.other, allHref: 'index.html' });
}

function indexPage(lang) {
  const items = config.documents
    .map((doc) => `<li><a href="${doc}.html">${escapeHtml(documents[doc][lang].title)}</a></li>`)
    .join('');
  const body = `<h1>${escapeHtml(config.appName[lang])}</h1><nav><ul>${items}</ul></nav>`;
  const otherHref = lang === 'ar' ? 'en/index.html' : '../index.html';
  return page({ lang, title: UI[lang].all, body, otherHref, otherLabel: UI[lang].other, allHref: 'index.html' });
}

const outputs = [
  ['src/app/core/legal/legal-documents.generated.ts', appModule()],
  ['backend/src/legal/terms-version.generated.ts', backendModule()],
  ['legal/site/index.html', indexPage('ar')],
  ['legal/site/en/index.html', indexPage('en')],
  ...config.documents.flatMap((doc) => [
    [`legal/site/${doc}.html`, documentPage(doc, 'ar')],
    [`legal/site/en/${doc}.html`, documentPage(doc, 'en')],
  ]),
];

let stale = 0;
for (const [relative, source] of outputs) {
  const file = path.join(root, relative);
  // The backend has its own (identical) prettier setup; the HTML is formatted for readable diffs.
  const formatted = await format(source, file);
  const current = existsSync(file) ? readFileSync(file, 'utf8') : null;
  if (current === formatted) continue;
  if (check) {
    console.error(`build-legal: out of date: ${relative}`);
    stale += 1;
    continue;
  }
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, formatted);
  console.log(`wrote ${relative}`);
}
if (check && stale) fail(`${stale} file(s) out of date: run npm run legal:build`);
if (check) console.log('build-legal: legal documents are up to date');
else console.log(`legal documents version ${config.version}: ${outputs.length} outputs checked`);
