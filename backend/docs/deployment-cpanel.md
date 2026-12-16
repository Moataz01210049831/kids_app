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
| `ARTWORK_STORAGE_PATH` | `/home/<user>/creativity-data/artworks` (required, see Artworks) |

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
curl https://moatazhelwa.com/creativity-api/v1/health/ready  # {"status":"ok","database":"up","storage":"up"}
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

## Artworks (Phase 4)

Children upload their artworks from the app. Each artwork is **private**: only the child and their parent
can see it. Approval, moderation and publishing come in later phases; the fields exist already
(`visibility: private`, `parentApproval: pending`, `moderation: pending`).

### Before the first deploy: check the server (read-only)

Run these in cPanel → **Terminal** (or SSH):

1. **glibc:** `ldd --version` and
   `node -p "process.report.getReport().header.glibcVersionRuntime"`.
   - Image processing uses `sharp`, whose prebuilt Linux binary needs **glibc ≥ 2.28**.
   - On an older system (e.g. CloudLinux 7, glibc 2.17) `sharp` can't load. The API still starts, but uploads
     answer `503 image_processing_unavailable`, and `stderr.log` says why. Tell me the version: the processor
     is behind an interface, so a WASM implementation can replace it.
2. **Resources:** cPanel → **Resource Usage**: physical memory (PMEM), processes (NPROC), entry processes (EP).
   One image at a time needs about 100–200 MB at peak for a 40 MP photo.
3. **Disk quota and inodes:** cPanel → **Disk Usage**. Each artwork is one folder with two files, about
   200–500 KB in total.
4. **Hosting policy:** Namecheap's AUP forbids using shared hosting as general file storage or backup.
   App content like this is normally fine. If the volume grows large, move to object storage (S3 / R2): only
   the storage class changes, the stored keys stay the same.
5. **Request size:** after deploying, upload a ~9 MB photo once to confirm LiteSpeed accepts it (10 MB limit).

### Storage

```
/home/<user>/
├── public_html/                     ← never used for artworks
├── creativity-api-app/              ← the app (replaced on every update)
└── creativity-data/artworks/        ← ARTWORK_STORAGE_PATH
    ├── .tmp/                        ← files being written (atomic write, then rename)
    └── {parentId}/{childId}/{artworkId}/
        ├── image.webp               ← max 2048 px, WebP q85
        └── thumbnail.webp           ← max 480 px, WebP q75
```

- Create the folder once: `mkdir -p ~/creativity-data/artworks && chmod 700 ~/creativity-data`.
- Add the variable `ARTWORK_STORAGE_PATH=/home/<user>/creativity-data/artworks` in **Setup Node.js App**
  (required in production). The app refuses to start if the path is inside `public_html` or inside the app
  folder, and `/health/ready` reports `"storage":"down"` if the folder isn't writable.
- All folder names are server-generated MongoDB ids. MongoDB stores only **relative keys**
  (`{parentId}/{childId}/{artworkId}/image.webp`), never an absolute path, a file name from the phone or a URL.
- Images are only served by the API after an ownership check in MongoDB. There is no public URL, and no token
  ever goes in a URL. The app downloads them with its normal `Authorization` header.
- Every upload is decoded and re-encoded:
  - Only JPEG, PNG and WebP are accepted, checked from the file content and not the name or `Content-Type`.
  - Header dimensions are checked before decoding: at most 8000 px per side and 40 MP, at least 64 px.
  - EXIF orientation is applied, then all metadata (EXIF, GPS, XMP, ICC) is removed and the image is
    converted to sRGB WebP.
  - The original file is never stored.

### Endpoints (under `/creativity-api/v1`)

| Method | Path | Token | Notes |
|---|---|---|---|
| POST | `/child-session/artworks` | child | multipart: `image` + `title` (1–40), `description?` (≤200), `category` (`drawing`/`coloring`/`stories`), `clientUploadId` (UUID). `201` new, `200` same `clientUploadId` again. 10 per 10 min |
| GET | `/child-session/artworks?cursor=&limit=` | child | the child's own artworks, newest first → `{items, nextCursor}` (limit ≤ 50) |
| GET / PATCH / DELETE | `/child-session/artworks/:id` | child | PATCH `{title?, description?, category?}`; DELETE → `204` |
| GET | `/child-session/artworks/:id/image` · `/thumbnail` | child | `image/webp`, `Cache-Control: private, no-store` |
| GET | `/artworks?childId=&cursor=&limit=` | parent (unlocked) | all the parent's children, or one child |
| GET | `/artworks/usage` | parent (unlocked) | `{usedBytes, limitBytes, maxArtworksPerChild, children[]}` |
| GET / DELETE | `/artworks/:id` | parent (unlocked) | parents can view and delete, not edit |
| GET | `/artworks/:id/image` · `/thumbnail` | parent (unlocked) | as above |

Ownership never comes from the request: `parentId` and `childId` are taken from the session. Brothers and
sisters can't see each other's artworks. Any artwork that isn't yours answers `404 artwork_not_found`, even
if it exists.

Errors: `400 image_required / validation_failed / invalid_cursor`, `413 payload_too_large`,
`415 unsupported_image_type / image_type_mismatch`, `422 corrupt_image / image_dimensions`,
`409 quota_exceeded` (with `scope`: `child` | `parent` | `storage`), `429` rate limit,
`503 server_busy` (queue full, `retryAfterSeconds`) / `storage_unavailable` / `image_processing_unavailable`.

Postman examples: [postman/artworks.postman_collection.json](postman/artworks.postman_collection.json).

### Consistency, deletion and cleanup

- **Upload order:**
  1. Process the image in memory.
  2. Reserve the quota atomically (child count, parent bytes, global bytes).
  3. Write both files.
  4. Insert the record.

  Any failure removes the files and gives the quota back. A retry with the same `clientUploadId` never
  creates a second artwork, even when two arrive at the same time.
- **Deleting an artwork** removes the record first, then its folder.
- **Deleting a child** removes all their artworks and `{parentId}/{childId}/`. **Deactivating** keeps them.
- **The sweeper** runs at startup and every hour while the process is alive. It removes temp files and
  artwork folders older than 1 hour that have no record. It never touches a folder that has a record.

**Maintenance command**, safe to run any time:

```bash
cd ~/creativity-api-app && npm run artworks:reconcile
# {"tempFiles":0,"orphanArtworks":0,"children":3,"accounts":1,"totalBytes":812345,"missingFiles":0}
```

It does three things:

- Removes orphans.
- Recomputes every usage counter from the records.
- Reports records whose files are missing. It never deletes records.

It can also run from cPanel → **Cron Jobs**, daily:
`cd ~/creativity-api-app && /home/<user>/nodevenv/creativity-api-app/24/bin/npm run artworks:reconcile`.
Copy the exact `nodevenv` path shown at the top of **Setup Node.js App**.

### Backups and restore

Atlas M0 has no automatic backups, and the hosting backup may be old. Back up both parts on the same day:

```bash
# Files (Terminal / weekly Cron Job): keep the last 4
mkdir -p ~/backups && tar -czf ~/backups/artworks-$(date +%F).tar.gz -C ~ creativity-data
ls -1t ~/backups/artworks-*.tar.gz | tail -n +5 | xargs -r rm --

# Database (on your computer, with MongoDB Database Tools installed):
mongodump --uri "<MONGODB_URI>" --db creativity_world --out ./backup-$(date +%F) \
  --excludeCollection sessions
```

Download the `.tar.gz` files from File Manager and keep a copy off the server.

**Restore:**

1. Stop the app (Setup Node.js App → Stop).
2. Extract the files: `tar -xzf ~/backups/artworks-YYYY-MM-DD.tar.gz -C ~`.
3. Restore the database: `mongorestore --uri "<MONGODB_URI>" --nsInclude 'creativity_world.*' ./backup-YYYY-MM-DD`.
4. Start the app, then run `npm run artworks:reconcile`.
   - It fixes the counters and removes files without a record.
   - `missingFiles` > 0 means some records have no files; the app shows a placeholder for those images.

### New environment variables

`ARTWORK_STORAGE_PATH` is **required in production**. These are optional, with defaults:

- `ARTWORK_MAX_UPLOAD_MB=10`
- `ARTWORK_MAX_PER_CHILD=300`
- `ARTWORK_MAX_MB_PER_PARENT=500`
- `ARTWORK_STORAGE_MAX_MB=5120`
- `IMAGE_PROCESSING_CONCURRENCY=1`

New indexes on `artworks` are created automatically: `child_gallery`, `parent_gallery` and
`upload_idempotency` (unique).

**Release note:** the zip still has no `node_modules`. **Run NPM Install** on the server fetches the Linux
build of `sharp`. Never upload a `node_modules` folder from Windows.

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
- **File storage**: artworks are on the hosting disk (see Artworks above). Watch the disk quota and inodes,
  and back them up together with the database.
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
