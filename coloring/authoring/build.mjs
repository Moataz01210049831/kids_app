// Builds coloring template SVGs from their sources in ./templates.
//   node coloring/authoring/build.mjs            -> every template
//   node coloring/authoring/build.mjs fox space  -> only these sources
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const OUT = fileURLToPath(new URL('../templates/', import.meta.url));
const requested = process.argv.slice(2);
const names = requested.length
  ? requested
  : readdirSync(`${HERE}templates`)
      .filter((f) => f.endsWith('.mjs'))
      .map((f) => f.slice(0, -4));

for (const name of names) {
  const module = await import(pathToFileURL(`${HERE}templates/${name}.mjs`).href);
  const t = module.default();
  const svg = t.svg();
  mkdirSync(`${OUT}${t.meta.category}`, { recursive: true });
  writeFileSync(`${OUT}${t.meta.category}/${t.meta.id}.svg`, svg);
  console.log(`${t.meta.id}: ${t.regions.length} regions, ${(svg.length / 1024).toFixed(1)} KB`);
}
