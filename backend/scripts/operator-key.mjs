// Creates an operator key for the /operator endpoints (Postman). Keep the key in a password manager;
// put only its sha256 in the server variable OPERATOR_KEY_HASH. A new key = run again and replace it.
import { createHash, randomBytes } from 'node:crypto';

const key = randomBytes(32).toString('base64url');
console.log(`Operator key (X-Operator-Key header, keep secret): ${key}`);
console.log(`OPERATOR_KEY_HASH: ${createHash('sha256').update(key, 'utf8').digest('hex')}`);
