// Builds release/creativity-api.zip for upload to cPanel: compiled dist/, app.js and the package files.
// node_modules is NOT included: cPanel installs production dependencies with "Run NPM Install".
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const FILES = ['dist', 'app.js', 'package.json', 'package-lock.json'];
const out = 'release';
const stage = join(out, 'creativity-api');
const zip = 'creativity-api.zip';

if (!existsSync('dist/main.js')) {
  console.error('dist/main.js not found. Run "npm run build" first.');
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const file of FILES) cpSync(file, join(stage, file), { recursive: true });

// Windows 10+ tar (bsdtar) writes zip with -a; elsewhere use zip. The full path matters: from Git Bash,
// plain `tar` is GNU tar, which ignores -a and writes a tar file named .zip.
const windowsTar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
const result =
  process.platform === 'win32'
    ? spawnSync(windowsTar, ['-a', '-cf', join('..', zip), ...FILES], { cwd: stage, stdio: 'inherit' })
    : spawnSync('zip', ['-qr', join('..', zip), ...FILES], { cwd: stage, stdio: 'inherit' });
if (result.status !== 0) {
  console.error(`Could not create the zip. Upload the folder ${stage} instead.`);
  process.exit(1);
}
console.log(`Created ${join(out, zip)} (and the unpacked folder ${stage}).`);
