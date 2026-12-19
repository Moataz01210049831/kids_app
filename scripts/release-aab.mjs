// Builds the signed Android App Bundle for Google Play:
//   ng build (production) -> npx cap sync android -> gradlew bundleRelease
// Needs android/keystore.properties (or KEYSTORE_PROPERTIES=<file>); see docs/android-release.md.
// Prints the AAB path, size and SHA-256. Never prints passwords.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const android = join(root, 'android');
const isWindows = process.platform === 'win32';

const propertiesFile = process.env.KEYSTORE_PROPERTIES ?? join(android, 'keystore.properties');
if (!existsSync(propertiesFile)) {
  console.error(`Missing ${propertiesFile}. Create the upload key first (docs/android-release.md).`);
  process.exit(1);
}
const keys = new Set(
  readFileSync(propertiesFile, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.split('=')[0].trim()),
);
const missing = ['storeFile', 'storePassword', 'keyAlias', 'keyPassword'].filter((key) => !keys.has(key));
if (missing.length > 0) {
  console.error(`keystore.properties is missing: ${missing.join(', ')}`);
  process.exit(1);
}

// Android Studio's bundled JDK, when JAVA_HOME isn't set.
const env = { ...process.env };
const studioJdk = ['Android Studio', 'Android Studio1']
  .map((dir) => `C:/Program Files/Android/${dir}/jbr`)
  .find((jdk) => existsSync(join(jdk, 'lib', 'jvm.cfg')));
if (!env.JAVA_HOME && isWindows && studioJdk) env.JAVA_HOME = studioJdk;

function run(command, args, cwd = root) {
  console.log(`\n> ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit', shell: isWindows });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run('npx', ['ng', 'build', '--configuration', 'production']);
run('npx', ['cap', 'sync', 'android']);
run(isWindows ? 'gradlew.bat' : './gradlew', ['bundleRelease'], android);

const aab = join(android, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab');
if (!existsSync(aab)) {
  console.error(`Build finished but ${aab} was not found.`);
  process.exit(1);
}
const sha256 = createHash('sha256').update(readFileSync(aab)).digest('hex').toUpperCase();
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
console.log(`\nAAB ready: ${aab}`);
console.log(`version ${version}, ${(statSync(aab).size / 1024 / 1024).toFixed(1)} MB, SHA-256 ${sha256}`);
