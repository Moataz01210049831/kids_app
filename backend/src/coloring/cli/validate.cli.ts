/**
 * Checks coloring template SVGs with exactly the server's validator, without a database or network:
 *   npm run coloring:validate -- ../coloring/templates/animals/teddy-bear.svg [more.svg ...] [--preview out-dir]
 * Prints one report per file; exits with 1 if any file is refused.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import {
  COLORING_DIFFICULTIES,
  type ColoringDifficulty,
  convertTemplate,
  difficultyWarning,
  serializeModel,
} from '../svg/convert-template';
import { renderPreview } from '../svg/render-preview';
import { SvgRejected } from '../svg/svg-error';

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const previewAt = args.indexOf('--preview');
  const previewDir = previewAt >= 0 ? args[previewAt + 1] : null;
  const files = args.filter((a, i) => !a.startsWith('--') && (previewAt < 0 || i !== previewAt + 1));
  if (!files.length) {
    console.error('Usage: npm run coloring:validate -- <file.svg> [...] [--preview <folder>]');
    return 2;
  }
  let failed = 0;
  for (const file of files) {
    try {
      const result = convertTemplate(readFileSync(file));
      const warnings = [...result.warnings];
      const difficulty = result.hints.difficulty;
      if (difficulty && (COLORING_DIFFICULTIES as readonly string[]).includes(difficulty)) {
        const mismatch = difficultyWarning(difficulty as ColoringDifficulty, result.regionCount);
        if (mismatch) warnings.push(mismatch);
      }
      const { json, sha256 } = serializeModel(result.body, result.hints.slug ?? 'template', 1);
      let preview: string | null = null;
      if (previewDir) {
        const image = await renderPreview(result.body);
        if (image) {
          mkdirSync(previewDir, { recursive: true });
          preview = path.join(previewDir, `${path.basename(file, '.svg')}.webp`);
          writeFileSync(preview, image);
        }
      }
      console.log(
        JSON.stringify({
          file: path.basename(file),
          valid: true,
          ...result.hints,
          regionCount: result.regionCount,
          modelBytes: json.length,
          sha256,
          warnings,
          smallRegions: result.smallRegions,
          ...(previewDir ? { preview: preview ?? 'not available (sharp has no SVG support here)' } : {}),
        }),
      );
    } catch (error) {
      failed++;
      if (error instanceof SvgRejected) {
        console.log(
          JSON.stringify({ file: path.basename(file), valid: false, code: `svg_${error.code}`, detail: error.detail }),
        );
      } else {
        console.log(
          JSON.stringify({
            file: path.basename(file),
            valid: false,
            code: 'read_failed',
            detail: (error as Error).message,
          }),
        );
      }
    }
  }
  return failed ? 1 : 0;
}

main().then((code) => process.exit(code));
