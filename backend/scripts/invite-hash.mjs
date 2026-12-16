// Closed beta invitation codes: prints the hash to put in INVITE_CODE_HASHES (comma-separated).
// The code itself never goes into the server environment, the app or the APK.
//
//   npm run invite:hash -- --generate     new random code + its hash
//   npm run invite:hash                   reads a code you chose from stdin (not echoed to shell history)
//
// Codes are compared without spaces/dashes and case-insensitively (same rule as the API).
import { randomBytes, randomInt, scrypt } from 'node:crypto';
import { createInterface } from 'node:readline';

const PARAMS = { ln: 15, r: 8, p: 3 }; // must match src/auth/password-hasher.service.ts
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I

const normalize = (code) => code.normalize('NFKC').replace(/[\s-]+/g, '').toUpperCase();

function generate() {
  const chars = Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`;
}

function hash(code) {
  const salt = randomBytes(16);
  return new Promise((resolve, reject) =>
    scrypt(code, salt, 32, { N: 2 ** PARAMS.ln, r: PARAMS.r, p: PARAMS.p, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err
        ? reject(err)
        : resolve(
            `$scrypt$v=1$ln=${PARAMS.ln},r=${PARAMS.r},p=${PARAMS.p}$${salt.toString('base64')}$${key.toString('base64')}`,
          ),
    ),
  );
}

async function readCode() {
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: false });
  process.stderr.write('Invitation code: ');
  for await (const line of rl) {
    rl.close();
    return line;
  }
  return '';
}

const generated = process.argv.includes('--generate');
const code = generated ? generate() : await readCode();
const normalized = normalize(code);
if (!/^[A-Z0-9]{6,40}$/.test(normalized)) {
  console.error('The code must have 6-40 letters/digits (spaces and dashes are ignored).');
  process.exit(1);
}
const result = await hash(normalized);
if (generated) console.log(`Code (give to the invited family): ${code}`);
console.log(`Hash (add to INVITE_CODE_HASHES): ${result}`);
