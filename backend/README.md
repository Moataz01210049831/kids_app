# عالم الإبداع API (NestJS + MongoDB)

Phase 1: environment validation, MongoDB/Mongoose, health and readiness, error handling, validation,
security headers, CORS, rate limiting and Swagger. Phase 2: parent registration and login (scrypt, JWT access
tokens, rotating refresh tokens, logout, roles). Phase 3: child profiles, server-enforced parent/child
session modes, and the 5-minute parent lock with password re-authentication. Phase 4: private artwork
upload and storage (sharp → WebP, files outside public_html, quotas, cleanup). Endpoints: see
docs/deployment-cpanel.md.

| Command | |
|---|---|
| `npm run start:dev` | dev server with reload (needs `.env`, see `.env.example`) |
| `npm test` | unit tests |
| `npm run test:e2e` | integration tests (in-memory MongoDB) |
| `npm run build` / `npm run package` | compile / build the cPanel release zip |
| `npm run artworks:reconcile` | remove orphan files, recompute usage counters, report missing files (after `build`) |

- Routes: `<API_BASE_PATH>/v1/...`. Health: `/v1/health`, `/v1/health/ready`. Docs: `/docs`.
- NestJS 12 is ESM-only while this app compiles to CommonJS; Node 24 loads it natively (`require(esm)`).
  Jest needs `--experimental-vm-modules` for the same reason; the npm scripts pass it.
- Artworks are stored under `ARTWORK_STORAGE_PATH` (local default `.data/artworks`); tests use temp folders.
- Deployment: [docs/deployment-cpanel.md](docs/deployment-cpanel.md).
