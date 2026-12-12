# Firebase setup – عالم الإبداع (Phase 1)

The app uses one **real online Firebase project** on the free **Spark** plan, shared by the web build and the
Android APK. Only Spark services are used:

| Service | Status | Notes |
|---|---|---|
| Authentication (email/password) | Used | Parent accounts only. Children have no credentials. |
| Cloud Firestore | Used | Deny-by-default rules in `firestore.rules`. |
| Cloud Storage | Not used | New projects need Blaze. Behind `ImageStorage` (`LocalImageStorage` for now). |
| Cloud Functions | Not used | Needs Blaze. Behind `ArtworkWorkflowGateway`. |
| App Check | Not yet | Needs a native Play Integrity plugin for the APK; planned for Phase 10. |

Billing is never required. Do not upgrade the project to Blaze.

## 1. Create the project (Firebase Console)

1. <https://console.firebase.google.com> → **Add project** → name it, e.g. `creativity-world`.
   Google Analytics is not needed.
2. Make sure the plan shown at the bottom left is **Spark (no-cost)**.

## 2. Enable Authentication

1. **Build → Authentication → Get started**.
2. **Sign-in method → Email/Password → Enable**. Leave "Email link" off.
3. **Settings → Authorized domains**: `localhost` is already there (used by `ng serve` and by the Capacitor
   Android WebView, which runs on `https://localhost`). Add the production web domain later (Phase 10).
4. Optional: **Templates** → set the email language to Arabic for the verification and password reset emails.
5. Optional: **Settings → Password policy** → require at least 8 characters.

## 3. Create Cloud Firestore

1. **Build → Firestore Database → Create database**.
2. Location: pick one close to the users, e.g. `eur3 (Europe)` or `me-central1`. It cannot be changed later.
3. Start in **production mode** (everything denied). The real rules are deployed in step 5.

## 4. Register the web app and copy the config

1. **Project settings (gear) → General → Your apps → Web (`</>`)** → nickname `creativity-world-web`.
   Do not enable Firebase Hosting.
2. Copy the `firebaseConfig` values into `src/environments/firebase.config.ts`.

These values are public identifiers that ship inside every build; they are safe to commit. Data is protected
by the Security Rules, not by hiding this config.

The Android APK uses the same **web** config through the Capacitor WebView, so no `google-services.json`
is needed in Phase 1 (it becomes necessary for push notifications / App Check later).

## 5. Deploy the Security Rules and indexes

```bash
npm run firebase:login                         # one-time, opens the browser
npx firebase use --add                         # pick the project, alias "default" (writes .firebaserc)
npm run firebase:deploy:rules                  # firestore.rules + firestore.indexes.json
```

Alternative without the CLI: paste `firestore.rules` into **Firestore → Rules → Publish**, and create the
index from `firestore.indexes.json` (children: `parentId` ↑, `createdAt` ↑) in **Firestore → Indexes**.

Always run `npm run test:rules` before deploying rules.

## 6. Moderators (manual)

Platform moderators are marked by a document `moderators/{uid}` created by hand in the Firestore console
(Data → Start collection `moderators` → Document ID = the moderator's Auth UID). No client can create one.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Dev server (`ng serve`), talks to the online project once configured |
| `npm run test:unit` | Angular unit tests (Vitest) |
| `npm run test:rules` | Firestore Security Rules tests on the local emulator (needs Java 11+; Android Studio's JDK is picked up automatically) |
| `npx ng build && npx cap sync android` then `cd android && ./gradlew assembleDebug` | Android debug APK |

The emulator is used only by `test:rules`; the app itself never connects to an emulator.

## Data model (Phase 1 scope)

| Collection | Owner | Client access |
|---|---|---|
| `parents/{uid}` | the parent | read/create/update own doc; fields `displayName`, `createdAt` only; no email copy |
| `children/{childId}` | `parentId` | owner-only read; create/update/delete with a verified email; nickname only, validated enums |
| `artworks/{id}` | `parentId` | read when published (parent approved + moderation passed) or own; **no client writes** |
| `moderators/{uid}` | console only | a user can read only their own doc |
| everything else | – | denied |

## Spark plan limits and cost notes

- Firestore free quota: 50k reads, 20k writes, 20k deletes per day; 1 GiB stored. Feeds must be paginated
  and use bounded queries (`limit`). The persistent local cache cuts repeat reads.
- Authentication: email/password is free for normal app usage.
- If a quota is exceeded the service stops until the next day; no charges happen on Spark.

## Known limitations (Phase 1)

- **No trusted backend on Spark.** Approval, moderation and publication must not be done by clients, so
  artwork writes are closed in the rules. Until Cloud Functions (Blaze) or an ASP.NET Core API exists, the
  artwork workflow keeps running on local mock data.
- **Child mode uses the parent's session.** Without custom claims (Admin SDK) the backend cannot tell child
  mode from parent mode; the UI restricts child mode and entering parent mode will require the password
  again (`AuthRepository.reauthenticate`, Phase 2).
- **Images are not uploaded.** Without Cloud Storage, new artwork images stay on the device and the feed uses
  bundled mock images. Images must never be stored as Base64 in Firestore (`isStorableImageUrl`).
- **No App Check yet**, so the rules are the only protection against scripted access with the public config.
