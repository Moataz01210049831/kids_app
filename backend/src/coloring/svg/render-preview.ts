import sharp from 'sharp';

import type { ColoringModelBody } from './convert-template';

export const PREVIEW_WIDTH = 400;
export const PREVIEW_HEIGHT = 500;

/**
 * SVG text written from the validated model only (never the uploaded file): paths and colors that
 * already passed the allowlist, so the renderer sees nothing but plain shapes.
 */
export function modelToSvg(body: ColoringModelBody, width = PREVIEW_WIDTH, height = PREVIEW_HEIGHT): string {
  const { style } = body;
  const regions = body.regions.map((r) => `<path fill="${r.suggested ?? '#ffffff'}" d="${r.d}"/>`).join('');
  const highlights = body.highlights.map((d) => `<path d="${d}"/>`).join('');
  const details = body.details.map((d) => `<path d="${d}"/>`).join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${body.viewBox.join(' ')}" preserveAspectRatio="xMidYMid meet">` +
    `<rect x="${body.viewBox[0]}" y="${body.viewBox[1]}" width="${body.viewBox[2]}" height="${body.viewBox[3]}" fill="#ffffff"/>` +
    `<g stroke="${style.stroke}" stroke-width="${style.regionWidth}" stroke-linejoin="round" stroke-linecap="round">${regions}</g>` +
    `<g fill="${style.highlight}" stroke="none">${highlights}</g>` +
    `<g fill="none" stroke="${style.stroke}" stroke-width="${style.detailWidth}" stroke-linejoin="round" stroke-linecap="round">${details}</g>` +
    `</svg>`
  );
}

/**
 * The colored preview (suggested colors) as WebP. Returns null when this sharp build cannot read SVG
 * (some hosts): the app then draws the card from the model itself.
 */
export async function renderPreview(body: ColoringModelBody): Promise<Buffer | null> {
  if (!sharp.format.svg?.input?.buffer) return null;
  try {
    return await sharp(Buffer.from(modelToSvg(body)), { limitInputPixels: 4_000_000 })
      .resize(PREVIEW_WIDTH, PREVIEW_HEIGHT, { fit: 'contain', background: '#ffffff' })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    return null;
  }
}
