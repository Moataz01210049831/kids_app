# Deploying the API to Namecheap cPanel (LiteSpeed / Node.js)

Production URL: `https://moatazhelwa.com/creativity-api` → routes under `/creativity-api/v1/...`
No Docker, root access or paid services are needed.

## 1. Build the release on your computer

```bash
cd backend
npm ci
npm run test:all        # unit + integration tests
npm run package         # builds dist/ and creates release/creativity-api.zip
```

Build locally, never on the server: shared hosting limits memory and CPU (CloudLinux LVE), and a TypeScript
build there can be killed.

The zip contains `dist/`, `app.js`, `package.json` and `package-lock.json`, but no `node_modules`
and no secrets.

## 2. Upload

1. cPanel → **File Manager** → create the folder `/home/<user>/creativity-api-app`. Keep it **outside
   `public_html`**, so the source and config are never served as files.
2. Upload `creativity-api.zip` there → **Extract** → delete the zip.

## 3. Create the Node.js application

cPanel → **Setup Node.js App** → **Create Application**:

| Field | Value |
|---|---|
| Node.js version | 24.x |
| Application mode | Production |
| Application root | `creativity-api-app` |
| Application URL | `moatazhelwa.com` / `creativity-api` |
| Application startup file | `app.js` |

**Environment variables** (same screen → *Add Variable*):

| Name | Value |
|---|---|
| `NODE_ENV` | `production` |
| `MONGODB_URI` | the Atlas connection string (secret, only here) |
| `MONGODB_DB_NAME` | `creativity_world` |
| `API_BASE_PATH` | `/creativity-api` |
| `CORS_ORIGINS` | `https://localhost` (Android app); add the web domain when the web build goes live |
| `TRUST_PROXY` | `1` |
| `JWT_ACCESS_SECRET` | a long random value (secret, see below); different from development |
| `JWT_ACCESS_TTL_MINUTES` | `15` |
| `REFRESH_TOKEN_TTL_DAYS` | `30` |
| `SWAGGER_ENABLED` | `false` (or `true` with the two variables below) |
| `SWAGGER_USER` / `SWAGGER_PASSWORD` | only when Swagger is enabled; password ≥ 12 characters |

Do **not** set `PORT`; the hosting provides it. `JWT_ISSUER` and `JWT_AUDIENCE` have safe defaults.

Generate `JWT_ACCESS_SECRET` on your computer and paste it only into cPanel:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Changing the secret invalidates every access token; apps renew them automatically with their refresh token.

Then click **Run NPM Install**, which installs the production dependencies from `package-lock.json`, and **Restart**.

## 4. Verify

```bash
curl https://moatazhelwa.com/creativity-api/v1/health        # {"status":"ok",...}
curl https://moatazhelwa.com/creativity-api/v1/health/ready  # {"status":"ok","database":"up"}
```

- `ready` returns 503 → Atlas is unreachable. Check Atlas **Network Access** for the server's outgoing IP,
  and the `MONGODB_URI`.
- Startup errors (for example invalid environment variables) appear in `stderr.log` in the application
  root. They name the variable, never its value.
- `stderr.log` showing "Password hashing (scrypt) is not available on this host" means the startup
  self-test failed (for example, the process memory limit is below about 64 MB); the app refuses to start
  rather than run without it (see Authentication below).
- The prefix works whether LiteSpeed forwards `/creativity-api/...` or strips it; both are handled.

## 5. Updating

Run `npm run package` again, upload and extract it over the old files (replace `dist/`), then
**Run NPM Install** if dependencies changed, then **Restart**. Or `touch tmp/restart.txt` in the app root.

## Authentication (Phase 2)

Endpoints under `/creativity-api/v1/auth`:

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/register` | public | name, email, password → parent account + tokens. 10/hour per IP |
| POST | `/login` | public | 10/min per IP; per account: 5 free failures, then 30 s, 1, 2, 4 ... 15 min |
| POST | `/refresh` | public | rotates the refresh token; reusing an old one ends the session |
| POST | `/logout` | public | body `{refreshToken}`; idempotent |
| POST | `/logout-all` | access token | ends every session of the account |
| GET | `/me` | access token | current user |

- Public registration only creates `parent` accounts. A moderator is made by an operator: in Atlas, set
  `role: "moderator"` on the user document in `users`.
- Passwords: **scrypt from Node.js's built-in `crypto`** (OpenSSL), so there is no native npm module and no
  GLIBC requirement. (Argon2 was dropped: its prebuilt binary needs GLIBC 2.34, newer than the
  Namecheap servers.)
  - Parameters N=2^15, r=8, p=3 (OWASP-listed scrypt setting, 32 MiB per hash), 16-byte random salt,
    32-byte key, compared with `timingSafeEqual`.
  - Stored as `$scrypt$v=1$ln=15,r=8,p=3$<salt>$<key>`, so the parameters can be raised later: older
    hashes are upgraded automatically on the next successful login.
  - At most 2 hashes are computed at once (about 64 MB peak); more requests wait in line.
  - Unknown emails still cost one full hash (no timing difference). Hashes in an unknown format are
    rejected and logged, never deleted or changed.
  - The API runs a hash and verify self-test at startup.
- No production accounts existed when Argon2 was replaced (it never started on the server), so no
  migration was needed.
- Stored data: `users` (password hash never returned) and `sessions` (SHA-256 hashes of refresh tokens
  only). The unique email index and session indexes are created automatically once connected.
- Email verification and password reset are not implemented yet; `emailVerified` stays `false`.

Smoke test after deploying:

```bash
curl -X POST https://moatazhelwa.com/creativity-api/v1/auth/login \
  -H 'Content-Type: application/json' -d '{"email":"nobody@example.com","password":"x"}'
# → 401 {"code":"invalid_credentials", ...}
```

## Child profiles and session modes (Phase 3)

Every device sign-in is one document in `sessions`, and it is always in exactly one **mode**:

- `parent`: parent access token, audience `JWT_AUDIENCE`.
- `child`: restricted child token, audience `JWT_AUDIENCE:child`. It can only call the
  `child-session/*` endpoints.

Each switch between modes (parent → child, child → child, child → parent) does three things:

- Replaces the refresh token.
- Increases the session's `generation`.
- Changes the mode, in a single atomic MongoDB update.

Access tokens carry the generation, and every request checks the session's current mode and generation
in the database. So every token issued before a switch stops working immediately, including the old
parent tokens after returning to parent mode. A refresh or switch that races with another switch gets
`409 session_changed` or `401`, never the previous mode's credentials.

- **Absolute lifetime:** a session can't be refreshed past `SESSION_MAX_DAYS` (default 90) from the
  original sign-in.
- **Parent lock:** the parent area locks after `PARENT_IDLE_LOCK_MINUTES` (default 5) without parent
  activity, and immediately when the parent taps "back to child mode".
  - The server enforces it: parent-only endpoints answer `401 parent_locked`.
  - Unlocking needs the account password via `POST /auth/reauthenticate`, which also rotates the
    tokens. Refreshing does not unlock.
  - Child mode is not affected.

Endpoints (all under `/creativity-api/v1`):

| Method | Path | Token | Notes |
|---|---|---|---|
| POST | `/auth/reauthenticate` | parent (may be locked) | `{password}` → unlocks and returns new tokens. 5/min |
| POST | `/auth/activity` | parent | keeps the parent area unlocked while in use |
| POST | `/auth/lock` | parent (may be locked) | locks the parent area now |
| POST | `/children` | parent | `{displayName, dateOfBirth: "YYYY-MM-DD", avatarId, interests?}` |
| GET | `/children` | parent | full list, including date of birth and status |
| GET | `/children/profiles` | parent (may be locked) | picker: active children, `{id, displayName, age, avatarId}` only |
| GET / PATCH / DELETE | `/children/:id` | parent | DELETE is permanent; the app asks for confirmation first |
| POST | `/children/:id/deactivate` / `activate` | parent | deactivating ends that child's sessions |
| POST | `/children/:id/session` | parent (may be locked) | enters child mode → child tokens |
| GET | `/child-session/me` | child | current child (age only, never the date of birth) |
| GET | `/child-session/siblings` | child | sibling picker, no password needed |
| POST | `/child-session/switch` | child | `{childId}` → new child tokens |
| POST | `/child-session/exit` | child | `{password}` → back to an unlocked parent session, new tokens. 5/min |
| POST | `/child-session/refresh` | public | `{refreshToken}` of a child-mode session |

Other rules:

- **Ownership:** another parent's child always answers `404 child_not_found`.
- **Deactivated or deleted child:** that child can't start, refresh or continue a session.
- **Profile limit:** `MAX_CHILDREN_PER_PARENT` (default 20) is enforced atomically, so parallel requests
  can't exceed it.
- **Sign out:** `POST /auth/logout` with the current refresh token works in either mode, with no password.
- **Date of birth:** stored as `YYYY-MM-DD`.
  - It must be a real calendar date, not in the future, from 1900 onwards.
  - No age range is enforced.

**After deploying Phase 3:** existing sessions are upgraded at startup to parent mode with a locked parent
area. Users stay signed in, but must enter their password once to open the parent area. Children created in
the older app versions were only stored on the device and are not on the server. The app offers to clear
them from the device and never uploads them.

New environment variables are all optional, and the defaults above apply: `SESSION_MAX_DAYS`,
`PARENT_IDLE_LOCK_MINUTES`, `MAX_CHILDREN_PER_PARENT`. No new indexes need to be created by hand. They are
created automatically and fit Atlas M0 (the free tier).

## HTTPS

The Android app refuses plain HTTP. Keep **AutoSSL** (cPanel → SSL/TLS Status) active for `moatazhelwa.com`.
Helmet sends `upgrade-insecure-requests`. A `.htaccess` redirect from HTTP to HTTPS on the domain is
recommended.

## Hosting limitations to keep in mind

- **Idle shutdown and cold starts.** LiteSpeed stops idle Node processes; the first request afterwards is
  slower (process start plus the Atlas connection).
- **Several processes.** The hosting may run more than one process. In-memory state, such as the rate-limit
  counters, is per process. Login/brute-force limits will be stored in MongoDB (backend Phase 2).
- **No background workers or WebSockets.** Scheduled work should use cPanel **Cron Jobs**.
- **Resource limits** (RAM, CPU, process count) are enforced by CloudLinux. Production `node_modules` is about
  120 MB.
- **File storage** (artwork images, later phase): store files under the home directory, outside
  `public_html`, and serve them only through authorized endpoints. Watch the disk quota and back them up.
  `sharp` (image processing) needs a Linux binary and must be verified on the server first.
- **Atlas M0**: 512 MB storage, shared throughput, no automated backups. The connection pool is capped at 5.
  If the hosting's outgoing IP changes, update Atlas Network Access.

## Local development

```bash
cd backend
cp .env.example .env      # fill MONGODB_URI (a dev database, not production)
npm run start:dev         # http://localhost:3000/v1/health, Swagger at http://localhost:3000/docs
```

Integration tests use an in-memory MongoDB and the `creativity_world_test` database (downloaded once, about
100 MB). The test helper refuses any non-local MongoDB URI, so tests can never touch Atlas.
