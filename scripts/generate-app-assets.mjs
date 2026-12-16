// Generates the Android launcher icons, the native splash images, the in-app splash image and the
// favicon from resources/icon.png and resources/splash.png.
//
//   node scripts/generate-app-assets.mjs        (then: npx cap sync android)
//
// Uses the backend's sharp (cd backend && npm ci first), so the app itself gets no new dependency.
import { mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sharp = createRequire(join(root, 'backend', 'package.json'))('sharp');

const ICON = join(root, 'resources', 'icon.png');
const SPLASH = join(root, 'resources', 'splash.png');
const RES = join(root, 'android', 'app', 'src', 'main', 'res');
const ASSETS = join(root, 'src', 'assets');

/** Cream of the splash artwork: native splash background and in-app splash fallback. */
export const SPLASH_BACKGROUND = '#FEF3E4';

// The icon artwork is a rounded blue tile on a white square: keep only the tile.
const TILE = { left: 3, top: 6, size: 1242, radius: 372 };
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

const roundedMask = (size, radius) =>
  Buffer.from(
    `<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}" ry="${radius}"/></svg>`,
  );
const circleMask = (size) =>
  Buffer.from(
    `<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/></svg>`,
  );

/** The tile at `size` px with transparent rounded corners. */
async function tile(size) {
  const radius = Math.round((TILE.radius / TILE.size) * size);
  const square = await sharp(ICON)
    .extract({ left: TILE.left, top: TILE.top, width: TILE.size, height: TILE.size })
    .resize(size, size)
    .png()
    .toBuffer();
  return sharp(square)
    .composite([{ input: roundedMask(size, radius), blend: 'dest-in' }])
    .png()
    .toBuffer();
}

async function launcherIcons() {
  for (const [name, scale] of Object.entries(DENSITIES)) {
    const dir = join(RES, `mipmap-${name}`);
    const legacy = Math.round(48 * scale);
    // Legacy icons (only used by launchers without adaptive icons).
    await sharp(await tile(legacy)).toFile(join(dir, 'ic_launcher.png'));
    const square = await sharp(ICON)
      .extract({ left: TILE.left, top: TILE.top, width: TILE.size, height: TILE.size })
      .resize(legacy, legacy)
      .png()
      .toBuffer();
    await sharp(square)
      .composite([{ input: circleMask(legacy), blend: 'dest-in' }])
      .png()
      .toFile(join(dir, 'ic_launcher_round.png'));

    // Adaptive icon foreground: 108dp canvas; the launcher shows about the middle 72dp, so the tile
    // takes 72dp and the blue background layer fills the rest.
    const canvas = Math.round(108 * scale);
    const art = Math.round(72 * scale);
    await sharp({ create: { width: canvas, height: canvas, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: await tile(art), gravity: 'center' }])
      .png()
      .toFile(join(dir, 'ic_launcher_foreground.png'));
  }
}

/** WebP (minSdk 26) keeps the APK small; the old PNG of the same name must go (duplicate resource). */
function splashFile(folder) {
  rmSync(join(RES, folder, 'splash.png'), { force: true });
  return join(RES, folder, 'splash.webp');
}

/** Native splash (shown by older Android versions): the artwork cropped to each screen shape. */
async function nativeSplash() {
  const port = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };
  for (const [name, [w, h]] of Object.entries(port)) {
    await sharp(SPLASH)
      .resize(w, h, { fit: 'cover', position: 'centre' })
      .webp({ quality: 82 })
      .toFile(splashFile(`drawable-port-${name}`));
    // Landscape: the portrait artwork centred on the cream background.
    const art = await sharp(SPLASH).resize({ height: w }).png().toBuffer();
    await sharp({ create: { width: h, height: w, channels: 3, background: SPLASH_BACKGROUND } })
      .composite([{ input: art, gravity: 'center' }])
      .webp({ quality: 82 })
      .toFile(splashFile(`drawable-land-${name}`));
  }
  const art = await sharp(SPLASH).resize({ height: 320 }).png().toBuffer();
  await sharp({ create: { width: 480, height: 320, channels: 3, background: SPLASH_BACKGROUND } })
    .composite([{ input: art, gravity: 'center' }])
    .webp({ quality: 82 })
    .toFile(splashFile('drawable'));
}

async function webAssets() {
  mkdirSync(join(ASSETS, 'splash'), { recursive: true });
  await sharp(SPLASH)
    .resize({ width: 1024 })
    .webp({ quality: 80 })
    .toFile(join(ASSETS, 'splash', 'splash.webp'));
  await sharp(await tile(128)).toFile(join(ASSETS, 'icon', 'favicon.png'));
  // Store listing icon (not bundled in the app).
  await sharp(await tile(512)).toFile(join(root, 'resources', 'icon-512.png'));
}

await launcherIcons();
await nativeSplash();
await webAssets();
console.log('App icons and splash images generated. Run: npx cap sync android');
