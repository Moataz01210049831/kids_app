// Runs the Firestore Security Rules tests against the local Firestore emulator.
// The emulator needs Java 11+; if JAVA_HOME is not set, Android Studio's bundled JDK is used when found.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const env = { ...process.env };
// On Windows a lower-case drive letter (c:\) makes Vitest load itself twice and fail; normalize it.
const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase());
if (!env.JAVA_HOME) {
  const candidates = [
    'C:/Program Files/Android/Android Studio/jbr',
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
    '/opt/android-studio/jbr',
  ];
  const found = candidates.find((dir) => existsSync(dir));
  if (found) env.JAVA_HOME = found;
}
if (env.JAVA_HOME) {
  const sep = process.platform === 'win32' ? ';' : ':';
  env.PATH = `${env.JAVA_HOME}/bin${sep}${env.PATH}`;
}

const result = spawnSync(
  'npx',
  [
    'firebase',
    'emulators:exec',
    '--only',
    'firestore',
    '--project',
    'demo-rules-test',
    '"npx vitest run --config vitest.rules.config.mts"',
  ],
  { stdio: 'inherit', env, cwd, shell: true },
);
process.exit(result.status ?? 1);
