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
| `COLORING_STORAGE_PATH` | `/home/<user>/creativity-data/coloring` (required, see Coloring World) |
| `INVITE_CODE_HASHES` | hashes of the invitation codes (required for the closed beta, see Phase 5) |
| `OPERATOR_KEY_HASH` | sha256 of the operator key (see Phase 5); unset = operator endpoints off |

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
- Email verification is not implemented; `emailVerified` stays `false`. Password recovery: see
  *Account deletion and password recovery* below.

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
# Files (Terminal / weekly Cron Job). Deleted accounts must not survive in backups for more than 30 days
# (Privacy Policy), so archives older than 30 days are removed:
mkdir -p ~/backups && tar -czf ~/backups/artworks-$(date +%F).tar.gz -C ~ creativity-data
find ~/backups -name 'artworks-*.tar.gz' -mtime +30 -delete

# Database (on your computer, with MongoDB Database Tools installed):
mongodump --uri "<MONGODB_URI>" --db creativity_world --out ./backup-$(date +%F) \
  --excludeCollection sessions
```

Download the `.tar.gz` files from File Manager and keep a copy off the server.

**30-day rule (promised in the Privacy Policy):** every copy (server archives, downloaded archives and
`backup-YYYY-MM-DD` database dumps on your computer) is deleted once it is older than 30 days. Restoring
a backup can bring back an account deleted after that backup was made: after a restore, delete such
accounts again with `POST /operator/accounts/delete` (see below).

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

## Publication, Explore and closed beta (Phase 5)

Children can ask to share an artwork in **Explore**. Only a parent's approval publishes it. Other children
see it by nickname and predefined avatar only (never age, date of birth, family or parent details) and can
send predefined encouragements (no comments, no likes or saves, no free text anywhere).

### Lifecycle

```
private ──child asks──▶ pending ──parent approves──▶ published ──parent / operator──▶ unpublished
   ▲                      │  └──parent rejects (reason)──▶ rejected                        │
   └──child withdraws─────┘                                                                │
rejected / unpublished ──child asks again──▶ pending  (not when the operator blocked it) ◀─┘
```

- **Approval publishes at once**. It needs the privacy notice: the parent ticks that the image, title and
  description have no personal photos, full names, phones, addresses, school names or other identifying
  information (`acknowledgedNotice: true`, `noticeVersion`).
- **Every decision names `revision` and `contentVersion`** as the parent saw them. If the child edited
  the artwork, or another decision happened first, the server answers `409 content_changed` /
  `stale_decision` and the app reloads the artwork. An old decision can never override a newer one.
- **Editing published or pending content** takes it out of Explore and back to `pending`.
- **Rejections** use predefined reasons (`unclear_image`, `personal_info`, `not_suitable`,
  `needs_finishing`). The child reads a kind sentence for each one.
- **History** (last 100 transitions: who, when, from/to, reason, notice version) is written in the same
  atomic update as the state, so a crash can never leave state and history out of step.
- **Rate limit**: `PUBLICATION_REQUESTS_PER_HOUR` (default 5) requests per child per hour → `429`.
- **The operator lock** (`blocked`) keeps an artwork out of Explore; neither the child nor the parent can
  publish it again until the operator restores it.

### Who sees what

| | Sees |
|---|---|
| The artist (child) | own artworks in every state, the rejection reason, counts of encouragements |
| Siblings / other families' children | published artworks only, nickname + avatar, counts, which encouragements *they* sent |
| The parent | all their children's artworks, states, history, counts; publishes, rejects, unpublishes, deletes |
| The operator (Postman) | reported artworks: title, state, nickname, report counts and reasons, the image. Never who reported |

Every Explore read (feed, details, image, thumbnail, reactions) also checks the artist's child record
itself, so a deactivated or deleted child's artworks disappear at once (`404`).

### Endpoints (under `/creativity-api/v1`)

| Who | Method and path | |
|---|---|---|
| child | `POST /child-session/artworks/:id/publication-request` | ask to publish |
| child | `DELETE /child-session/artworks/:id/publication-request` | withdraw a pending request |
| parent | `GET /artworks?state=pending\|published\|...` | the approvals list |
| parent | `GET /artworks/summary/publication` | per-child counts by state and encouragements received |
| parent | `POST /artworks/:id/approve` | `{revision, contentVersion, acknowledgedNotice: true, noticeVersion: 1}` |
| parent | `POST /artworks/:id/reject` | `{revision, contentVersion, reason}` |
| parent | `POST /artworks/:id/unpublish` | out of Explore at once |
| parent | `GET /artworks/:id/history` | publication history |
| child | `GET /explore/artworks?sort=recent\|popular&category=&q=&cursor=&limit=` | Explore feed (server search in titles) |
| child | `GET /explore/artworks/:id`, `/:id/image`, `/:id/thumbnail` | details and images (`private, no-store`) |
| child | `PUT` / `DELETE /explore/artworks/:id/reactions/:type` | `love, colors, star, artist, wow, keep-going` |
| child | `POST /explore/artworks/:id/report` | `{reason}`: `inappropriate, personal_info, scary, not_artwork, other`. Also hides it for that child. 10 per day |
| child | `POST` / `DELETE /explore/artworks/:id/hide` | "don't show me this" (500 per child) |
| child | `POST /explore/artworks/:id/report-artist` | `{reason}` (same reasons): reports the artist of this artwork. One per child and artist; also hides all their artworks for that child. Shares the 10 per day with artwork reports |
| child | `POST /explore/artworks/:id/hide-artist` | "hide all artworks from this artist" (200 artists per child). The child can't undo it |
| parent | `GET /blocked-artists` | artists the parent's children hid: block id, childId, nickname, avatar (never the artist's id) |
| parent | `DELETE /blocked-artists/:id` | show that artist to the child again (parent Settings in the app) |
| operator | `GET /operator/reports?limit=50` | most-reported first |
| operator | `GET /operator/reports/artists?limit=50` | reported artists: nickname, reasons, `reportedFromArtworkIds` and `sharedArtworkIds` (their artworks in Explore now) |
| operator | `GET /operator/artworks/:id/image` | look at a reported image |
| operator | `POST /operator/artworks/:id/remove` | emergency removal: unpublished and blocked |
| operator | `POST /operator/artworks/:id/restore` | lifts the block (stays unpublished) |

Postman: [postman/phase5.postman_collection.json](postman/phase5.postman_collection.json).

### Closed beta: invitation codes

While invites are required (production default), registration needs a valid code, and **older accounts
must enter one once at their next login** (existing sessions answer `401 beta_access_required`, the app
signs out and the login screen asks for the code). After that the account is marked (`betaAccessAt`) and
never asked again.

1. On your computer: `cd backend && npm run invite:hash -- --generate`. It prints a code like
   `K7QM-2XRP-9TWA` and its hash. Send the **code** to the invited family (privately). Put only the
   **hash** in cPanel.
2. cPanel → Setup Node.js App → `INVITE_CODE_HASHES` = the hash (several hashes: comma-separated, e.g.
   one code per family or per wave) → **Restart**.
3. **Rotate**: generate a new code, replace (or add) its hash, Restart. No new APK; codes are never in the
   app. Removing a hash stops new registrations with that code; accounts already admitted stay admitted.

Codes are compared without spaces or dashes and case-insensitively. 5 wrong codes from one IP in 15
minutes → `429 invite_code_throttled` (in memory, per process).

### Operator key (safety without a dashboard)

1. `cd backend && npm run operator:key`. Keep the **key** in your password manager.
2. cPanel → `OPERATOR_KEY_HASH` = the printed sha256 → Restart.
3. In Postman, set the collection variable `operatorKey`. Requests send it as the `X-Operator-Key` header.

Without the variable, or with a wrong key, the operator endpoints answer `404` (as if they did not exist).
They are not in Swagger and are limited to 30 requests per minute.

**Routine**: check `GET /operator/reports` **and** `GET /operator/reports/artists` daily. For anything
unsafe, `remove` first (immediate), then look closer. For a reported artist, look at each id in
`sharedArtworkIds` with `/operator/artworks/:id/image` and `remove` the ones that break the rules. Tell
the family when appropriate. Reports are never acted on automatically; artist blocks only change what
the reporting child sees.

### Migration (automatic, at startup)

No manual step. At the first start of the new version:

- Every Phase 4 artwork gets `publication.state = private` with empty history and zero encouragements;
  the reserved Phase 4 fields (`visibility`, `parentApproval`, `moderation`) are removed. It is
  idempotent and runs only for artworks without a publication state.
- New collections and indexes are created: `artwork_reactions` (unique per artwork + child + type),
  `artwork_reports` (one per artwork + child), `artwork_hides`, `artist_blocks` (one per child +
  artist) and `artist_reports` (one per child + artist), plus partial indexes on published
  artworks for the Explore sorts.
- Nothing becomes public by itself: no artwork is published without a new request and approval.

`npm run artworks:reconcile` now also:

- repairs the artists' active flag on artworks from the children records (`childActiveRepaired`);
- deletes reactions, reports and hides of artworks or children that no longer exist
  (`orphanReactions`, `orphanReports`);
- recounts every artwork's encouragements from the reactions collection, which is the source of truth
  (`recounted`).

### Deploying Phase 5

1. **Back up first** (files and database, see *Backups and restore* above).
2. On your computer: `npm ci && npm run test:all && npm run package`.
3. Create the invitation hash(es) and the operator key (above); add `INVITE_CODE_HASHES` and
   `OPERATOR_KEY_HASH` in cPanel. `PUBLICATION_REQUESTS_PER_HOUR` is optional.
4. Upload and extract the zip over the app (replace `dist/`), **Run NPM Install**, **Restart**.
5. Check `stderr.log` for "Migrated N artworks to the publication lifecycle" (only if there were
   artworks), then `GET /health/ready`.
6. **Sharp check**: upload one image from the APK. If it fails with `503`, read `stderr.log`
   (`sharp` load errors name the missing library) and see the Phase 4 server check.
7. Run `npm run artworks:reconcile` once.
8. Install the new APK; sign in (older accounts: with an invitation code).

### Rollback

1. Setup Node.js App → **Stop**.
2. Put back the previous release's `dist/` (keep the previous zip until Phase 5 is accepted).
3. **Start**. The Phase 4 code does not read the new fields or collections, and nothing is deleted.
   The migration removed the unused Phase 4 fields (`visibility`, `parentApproval`, `moderation`); they
   were only labels then. This path was not tested on a migrated database: if it matters, try it first on a
   copy (`mongorestore` into a test database).
4. Install the previous APK.
5. Only if data must also go back: restore the backup from step 1 (this loses everything since). To roll
   forward again later, just redeploy Phase 5; the migration is idempotent.

### Limitations (closed beta)

- **No remote revocation**: an image a child already saw cannot be erased from that device. Images are
  sent `private, no-store`, kept only in memory as object URLs and released on unpublish, sign-out,
  child switch and when the server answers `404`; Explore is re-checked on screen entry and app resume.
- **Encouragement counts are eventually consistent**: the reactions collection is authoritative and the
  counts on the artwork follow it within one request. After a crash in between, `artworks:reconcile`
  recounts them.
- **Popular paging**: counts can change while a child scrolls, so "popular" pages may rarely repeat or skip
  an item (the app removes duplicates). "Recent" paging is stable.
- **Notifications are local**: the child sees changes (published, rejected with reason, unpublished,
  removed) when the app loads their first gallery page. No push notifications.
- **In-memory limits** (invite failures, request throttles) are per Node process and reset on restart.
- **Search** is a case-insensitive title match (no Arabic stemming), limited to 40 characters.
- **The operator** works through Postman only; there is no moderation dashboard or automatic image
  scanning. Reports are reviewed by a person.

## Account deletion and password recovery (Play readiness P3)

### Endpoints (under `/creativity-api/v1`)

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/account/delete` | parent, unlocked | body `{password}` → 204. 5 per 15 min. Deletes everything (below) |
| POST | `/auth/password/forgot` | public | body `{email}` → 202, same answer for unknown emails. 5/hour per IP, 3 codes/hour per account |
| POST | `/auth/password/reset` | public | body `{email, code, newPassword}` → 204. 10 per 15 min. Ends every session |
| POST | `/operator/accounts/delete` | `X-Operator-Key` | body `{email}` → `{deleted}`. For requests received by email |
| GET/POST | `/web/account/delete` | public | **Account deletion web page** (Play Console URL). Email + password + confirmation |
| GET/POST | `/web/password/forgot`, POST `/web/password/reset` | public | Password recovery web pages |

- Web pages: plain server-rendered HTML, no JavaScript, `Content-Security-Policy: default-src 'none'`,
  `no-store`, same throttling as the API, one message for wrong passwords and unknown emails.
- **Play Console → App content → Data deletion URL:**
  `https://moatazhelwa.com/creativity-api/v1/web/account/delete`
- What deletion removes, in this order (safe if interrupted):
  1. `deletionRequestedAt` is set: from now on the account can not sign in.
  2. Every session is revoked.
  3. Every child profile, through the normal child deletion (artworks, image files, reactions given and
     received, reports, hides; encouragement counts on other children's artworks are recomputed).
  4. Leftover artworks and the parent's storage folder.
  5. Reset codes, session records, then the user record. A confirmation email is sent.
- An interrupted deletion (crash, restart) is finished automatically about 5 s after the next start, and
  by `npm run artworks:reconcile` (output: `accountsDeleted`).
- Reset codes: 8 digits, stored only as HMAC-SHA256 (keyed with `JWT_ACCESS_SECRET`), valid 30 minutes,
  5 wrong tries, single use, a new code replaces older ones, records expire through a TTL index.
- Logs never contain codes, email addresses or passwords.

### Email (cPanel mailbox, free with the hosting)

1. cPanel → **Email Accounts** → *Create*: the sending mailbox `mailbox@moatazhelwa.com`, with a
   long random password. Nobody needs to read it; incoming mail can be ignored.
2. Same page → *Connect Devices* on that mailbox: note the **outgoing server** (usually
   `moatazhelwa.com` (or `mail.moatazhelwa.com`), port **465**, SSL/TLS).
3. cPanel → **Email Deliverability** → the domain must show **SPF** and **DKIM** as *Valid*. If not,
   press *Repair* (records on Namecheap DNS) or add the records it shows. Without them, Gmail and others
   put the codes in spam or refuse them.
4. Setup Node.js App → environment variables:

| Variable | Value |
|---|---|
| `SMTP_HOST` | `moatazhelwa.com` |
| `SMTP_PORT` | `465` |
| `SMTP_USER` | `mailbox@moatazhelwa.com` |
| `SMTP_PASSWORD` | the mailbox password (only here, never in files or chat) |
| `MAIL_FROM` | `عالم الإبداع <mailbox@moatazhelwa.com>` |

`SMTP_SECURE` is not needed for 465 (TLS from the first byte, certificate verified). If sending fails with a
certificate host name error, use the outgoing server name shown in *Connect Devices* as `SMTP_HOST`.
Restart the app. Then test once: open
`/creativity-api/v1/web/password/forgot`, enter your own account's email, check the code arrives (and
not in spam). Without `SMTP_HOST` the app still starts; password recovery answers 503
`email_unavailable`, account deletion keeps working.

- Shared hosting limits outgoing mail per hour (check the limit of your plan); the 3 codes/hour per
  account and 5 requests/hour per IP keep normal use far below it.
- The mailbox address is used only as sender; it is not shown in the app or the legal documents.

### Deploying P3

1. Back up first (*Backups and restore*). No migration: `password_resets` and the
   `deletionRequestedAt` field are additive; existing accounts and artworks are untouched.
2. Upload the new build, `npm install --omit=dev` (new dependency: `nodemailer`, pure JavaScript).
3. Set the email variables, restart, run the email test above.
4. The legal documents are now version `2026-12-23`: existing accounts accept them once in the app.
   Upload the regenerated `legal/site` files if you publish them.

## Public legal pages (Google Play privacy policy URL)

Google Play needs a public URL for the privacy policy (store listing and Data safety). The pages are
static HTML generated from `legal/ar` and `legal/en` (`npm run legal:build`, in the app folder); they
have no scripts, no external files and no tracking. They are not served by the API.

1. On your computer, in the app folder: `npm run legal:build`, then make a zip of the **contents** of
   `legal/site` (the files `index.html`, `privacy.html`, `terms.html`, `child-safety.html`,
   `community-guidelines.html` and the `en` folder), not of the folder itself.
2. cPanel → **File Manager** → `public_html` → **+ Folder** → `creativity-world`. Do not use the
   `creativity-api` folder or the Node.js app folder.
3. Open `public_html/creativity-world` → **Upload** → the zip → back in File Manager, right-click the zip
   → **Extract** → delete the zip.
4. Check in a private browser window:
   - `https://moatazhelwa.com/creativity-world/privacy.html` (Arabic) and
     `https://moatazhelwa.com/creativity-world/en/privacy.html` (English) show the policy with the date
     of the last update;
   - the same for `terms.html`, `child-safety.html` and `community-guidelines.html`;
   - the address bar shows the padlock (HTTPS).
5. Google Play Console:
   - **Privacy policy** (App content → Privacy policy, and the store listing):
     `https://moatazhelwa.com/creativity-world/privacy.html`.
   - **Account deletion URL** (App content → Data safety → Data deletion):
     `https://moatazhelwa.com/creativity-api/v1/web/account/delete`.
   - **Child safety standards** (App content, for apps with user content):
     `https://moatazhelwa.com/creativity-world/child-safety.html`.

**Updating**: after any change in `legal/`, run `npm run legal:build` and upload the changed files again
(overwrite). The app has its own copy of the documents, built in at `npm run build`, so a policy change
also needs a new app release to show inside the app. A new `version` in `legal/legal.config.json`
asks every family to accept again; a new `effectiveDate` only changes the date shown.

### Deploying the artist reporting and hiding update

1. Back up first (*Backups and restore*). No migration: the collections `artist_blocks` and
   `artist_reports` and their indexes are created at startup; nothing existing changes.
2. Upload the new build (`npm run package` → `release/creativity-api.zip`), no new dependency, then
   `npm install --omit=dev` and **Restart**.
3. Verify (no data is changed):
   - `GET /health/ready` → ok;
   - `GET /blocked-artists` without a token → 401;
   - Postman (phase5 collection, operator key as the current value) → **Reported artists** → 200 `[]`;
     with a wrong key → 404.
4. Upload the regenerated legal pages (above).
5. Rollback: the previous zip. The two new collections are ignored by the old version; they can stay.

## Coloring World: template library

Coloring templates are the operator's content, kept on the server: metadata in MongoDB
(`coloring_templates`, `coloring_template_versions`), files in their own folder. Adding a template needs
**no app build and no API redeploy**: validate → upload (hidden) → look at the preview → activate, from
Postman (`docs/postman/coloring.postman_collection.json`) or `npm run coloring:upload`. Authoring rules,
the file format and the commands are in [coloring-templates.md](coloring-templates.md).

### Storage

```
/home/<user>/creativity-data/
├── artworks/                         ← ARTWORK_STORAGE_PATH (unchanged)
└── coloring/                         ← COLORING_STORAGE_PATH
    ├── .tmp/
    └── {templateId}/{version}/
        ├── model.json                ← what the app downloads (normalized regions)
        ├── preview.webp              ← 400×500, rendered from model.json (may be missing, see below)
        └── source.svg                ← the uploaded file, for review only: never served
```

- Create once: `mkdir -p ~/creativity-data/coloring`, then set `COLORING_STORAGE_PATH` in **Setup Node.js App**.
  **Required in production**: the app refuses to start without it, inside `public_html`, inside the app
  folder, or overlapping `ARTWORK_STORAGE_PATH` (the artwork sweeper would remove template folders).
- Versions are never deleted (drafts on devices refer to `slug@version`). Hiding a template
  (`/deactivate`) removes it from the library only.
- **Previews:** rendered with sharp from the validated model. If the hosting's sharp build has no SVG support,
  `hasPreview` is `false` and the app draws the card from the model itself. Check once after deploying:
  `POST /operator/coloring/validate?preview=true` must return an image.
- **Backups:** include `~/creativity-data/coloring` with the artwork folder, and the two collections with the
  database. The repository also keeps every template source under `coloring/templates/`.

### Endpoints (under `/creativity-api/v1`)

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/coloring/templates?category=&difficulty=&cursor=&limit=` | child or parent token | visible templates, current version; `ETag`, `Cache-Control: private, no-cache` |
| GET | `/coloring/templates/:slug/versions/:version/model` | child or parent token | JSON, `private, max-age=31536000, immutable`; also for hidden templates and older versions |
| GET | `/coloring/templates/:slug/versions/:version/preview` | child or parent token | WebP, immutable |
| POST | `/operator/coloring/validate[?preview=true]` | `X-Operator-Key` | multipart `svg`; report or preview image; nothing saved |
| POST | `/operator/coloring/templates` | `X-Operator-Key` | multipart `svg` + optional `slug`, `titleAr`, `titleEn`, `category`, `difficulty`, `sortOrder` (defaults: the SVG's data-*); starts **hidden** |
| GET | `/operator/coloring/templates[?active=&category=]` · `/templates/:slug` | `X-Operator-Key` | all templates · one with its versions and warnings |
| PATCH | `/operator/coloring/templates/:slug` | `X-Operator-Key` | titles, category, difficulty, sortOrder |
| POST | `/operator/coloring/templates/:slug/versions` | `X-Operator-Key` | multipart `svg` + `makeCurrent` (default true) |
| POST | `/operator/coloring/templates/:slug/current` | `X-Operator-Key` | `{"version": n}`: rollback |
| POST | `/operator/coloring/templates/:slug/activate` · `/deactivate` | `X-Operator-Key` | show / hide |
| GET | `/operator/coloring/templates/:slug/versions/:v/preview` · `/model` | `X-Operator-Key` | review |

Every uploaded SVG is checked by a strict allowlist (elements, attributes, structure, closed regions, limits:
300 KB, 150 regions, 20,000 path commands) and refused with `400 svg_<reason>` otherwise. No new dependency.
**Rotate the operator key (`npm run operator:key`) before using these routes in production.**

### Deploying Coloring World (C1)

**What changes:** only the API build (`dist/`). No new dependency (`package-lock.json` unchanged; `sharp` and
`multer` were already used for artworks). No migration: two new collections, created empty with their indexes at
startup (explicitly, because `autoIndex` is off in production). Existing collections, artworks, accounts and older
apps are untouched; older apps never call the new routes.

**New variable:** `COLORING_STORAGE_PATH` only (absolute, outside `public_html`, outside the app folder, not inside
`ARTWORK_STORAGE_PATH`). The app creates the folder and its `.tmp` itself. `OPERATOR_KEY_HASH` is replaced
(rotation below), not added.

1. **Back up** files and database (*Backups and restore*). Keep the previous release zip for rollback.
2. On your computer: `npm ci && npm run test:all && npm run package` → `release/creativity-api.zip`.
3. **Rotate the operator key** (the old one was exposed):
   1. On your computer: `npm run operator:key`. Save the key in your password manager only.
   2. cPanel → Setup Node.js App → replace `OPERATOR_KEY_HASH` with the printed sha256 (it is applied at the restart
      in step 5; the old key stops working then, for every operator route, reports included).
   3. Postman: set `operatorKey` as the **current value** (leave the initial value empty, so it is never synced or
      exported) in both `coloring` and `phase5` collections.
4. Upload the zip to the app root, extract over the old files (`dist/` replaced), delete the zip.
5. **Restart** (no "Run NPM Install" needed: dependencies did not change).
6. Verify (below), then add the templates: `npm run coloring:upload -- <file.svg> --sort 10` with
   `OPERATOR_API_URL` and `OPERATOR_KEY` in the environment only, look at the preview, then `--activate`
   (or Postman: validate → create → preview → activate).

**Verify after the restart:**

| Check | Expected |
|---|---|
| `stderr.log` | no "COLORING_STORAGE_PATH must…" and no "Coloring storage folder is not writable" |
| `GET /health/ready` | `200 {"database":"up","storage":"up"}` |
| `GET /coloring/templates` without a token | `401` |
| `GET /operator/coloring/templates` with the **old** key | `404` |
| same with the new key | `200 {"items":[]}` before any upload |
| `POST /operator/coloring/validate?preview=true` with a template | `200 image/webp` (else sharp has no SVG input here: templates still work, `hasPreview:false`) |
| "Validate SVG" with a file containing `<script>` | `400 svg_…`, nothing in `~/creativity-data/coloring` |
| upload + activate one template, then `GET /coloring/templates` with a child token | the template listed |
| `~/creativity-data/coloring/{id}/1/` | `model.json`, `preview.webp`, `source.svg` |
| existing app: sign in, artworks, Explore | unchanged |

**Rollback:**

1. Setup Node.js App → **Stop**; extract the previous release zip over the app (`dist/` replaced); **Start**.
2. The previous build ignores `coloring_templates`, `coloring_template_versions`, the coloring folder and the
   `COLORING_STORAGE_PATH` variable: nothing to delete, no data to restore. Keep them for the next attempt (rolling
   forward = redeploy; uploaded templates are still there).
3. Keep the new operator key (the previous build reads the same `OPERATOR_KEY_HASH`). Never go back to the exposed one.
4. To remove C1 completely (optional, only if abandoned): drop the two collections and delete
   `~/creativity-data/coloring`. No other data refers to them.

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
