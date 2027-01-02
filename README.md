# hexoflat

Turn-based tactical hex-grid co-op game. See [CLAUDE.md](./CLAUDE.md) for the game concept, target stack, and architecture rules, and [docs/MIGRATION-PLAN.md](./docs/MIGRATION-PLAN.md) for where the migration to that stack currently stands.

This doc is a practical guide to get the project running locally — for development or for manually testing a change.

## Repo layout

- `apps/web` — Vue 3 + Vite frontend (the game client)
- `apps/api` — NestJS backend (REST + WebSocket, Postgres via Drizzle)
- `apps/playwright` — end-to-end tests driving `apps/web` against a real `apps/api`
- `packages/engine` — the framework-free game engine shared by both apps

## Prerequisites

- Node.js 24 LTS — the exact version is in `.nvmrc`, and CI reads the same file. Other major versions are not supported (`engines` in `package.json`)
- [pnpm](https://pnpm.io) 11.17.0 — pinned in `package.json` (`packageManager`)
- Docker (only needed to run Postgres for the backend — the frontend alone doesn't need it)

## 1. Select the runtime and install dependencies

From the repo root, with [nvm](https://github.com/nvm-sh/nvm):

```bash
nvm install       # once: installs the version from .nvmrc
nvm use           # in each new terminal
corepack enable   # once for each Node.js version: makes the pinned pnpm available
node --version    # the version from .nvmrc
pnpm --version    # 11.17.0
```

Then install the dependencies of every workspace package, without a change of the lockfile:

```bash
pnpm install --frozen-lockfile
```

### WebStorm

1. Open **Settings → Languages & Frameworks → Node.js**.
2. In **Node interpreter**, select the version from `.nvmrc`: `~/.nvm/versions/node/v<version>/bin/node`.
3. In **Package manager**, select the `pnpm` of the same version.
4. Open a new terminal tab and run `nvm use`.
5. In your Run/Debug configurations, set **Node interpreter** to **Project**.

## 2. Run the backend (`apps/api`)

### 2.1 Start Postgres

```bash
docker compose -f docker-compose.dev.yml up -d
```

This starts Postgres on `localhost:5433` (not the default 5432, to avoid clashing with a local Postgres install) with a `hexoflat`/`hexoflat` user/db.

### 2.2 Push the schema

```bash
pnpm --filter @hexoflat/api db:push
```

### 2.3 Environment variables (optional for local dev)

`apps/api`'s defaults already match `docker-compose.dev.yml`, so **you don't need a `.env` file to run it locally**. `apps/api/.env.example` documents what's overridable — copy it to `.env` and export the values in your shell if you need to point at a different database or change the JWT settings (the API doesn't auto-load `.env` files, there's no dotenv wiring):

| Variable         | Default                                                  | Notes                                                                                        |
| ---------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `DATABASE_URL`   | `postgresql://hexoflat:hexoflat@localhost:5433/hexoflat` | matches `docker-compose.dev.yml`                                                             |
| `CORS_ORIGIN`    | `http://localhost:5173`                                  | must match wherever `apps/web` is served from                                                |
| `JWT_SECRET`     | `dev-insecure-secret-change-me`                          | **fine for local dev** — the API refuses to start on this default when `NODE_ENV=production` |
| `JWT_EXPIRES_IN` | `7d`                                                     |                                                                                              |
| `PORT`           | `3000`                                                   |                                                                                              |

### 2.4 Start the API

```bash
pnpm --filter @hexoflat/api start:dev
```

Runs on `http://localhost:3000` with auto-reload. Verify it's up:

```bash
curl http://localhost:3000/health
```

## 3. Run the frontend (`apps/web`)

No `.env` needed for local dev either — it defaults to `VITE_API_URL=http://localhost:3000`, i.e. the API from step 2.

```bash
pnpm --filter @hexoflat/web dev
```

Open `http://localhost:5173`. Register a new account on the login screen (there's no seeded user) — that's the whole flow: register → auto-logged-in → land on the world map.

## 4. Manual testing checklist

With both `apps/api` (step 2) and `apps/web` (step 3) running:

1. **Register** a new account on the login screen (username + password ≥ 8 chars + display name).
2. Confirm you land on `/world/camping` with a hero on the board.
3. Click an adjacent tile to **move** the hero; the steps counter in the top bar should update.
4. Interact with a resource tile (cut/mine/take) and confirm it shows up in the inventory overlay.
5. Refresh the page — you should be logged back out to `/login` (session currently lives in memory only, by design; see PR "Security-critical fixes").
6. Log back in with the same account to confirm credentials persisted correctly server-side.

## 5. Automated tests

Everything, across all packages, from the repo root:

```bash
pnpm turbo run lint typecheck test build
```

Individually:

```bash
pnpm --filter @hexoflat/engine test   # pure engine unit tests, no services needed
pnpm --filter @hexoflat/api test      # API unit tests, no services needed
pnpm --filter @hexoflat/web test      # frontend unit tests, no services needed
```

### End-to-end (Playwright)

E2E runs only locally; CI runs none. Docker must be running.

- Every `git push` runs the Husky pre-push hook: lint, typecheck and the approved
  list `scripts/pre-push-list.json`. A failed check blocks the push.
- `pnpm test:all` runs the full regression: engine, API, web, Playwright unit,
  scripts and every e2e. It prints one table and writes its reports to `logs/test-all/`.

Both use their own ports and their own database `hexoflat_e2e`, so the dev servers
stay up and the dev database `hexoflat` is not touched. Each run deletes all data in
`hexoflat_e2e` first. PostgreSQL is started when it is down. Set the address once:

```bash
grep '^E2E_DATABASE_URL=' apps/api/.env.example > apps/api/.env.e2e
```

One spec, with any Playwright flag:

```bash
sh scripts/pre-push-e2e.sh e2e/board/hero-movement.spec.ts --headed
```

Details: [`apps/playwright/README.md`](./apps/playwright/README.md).

## Troubleshooting

- **API won't start / `/health` unreachable** — check Postgres is up: `docker compose -f docker-compose.dev.yml ps`.
- **Login/register calls fail from the browser with a CORS error** — `apps/api`'s `CORS_ORIGIN` must match the origin `apps/web` is actually served from (default `http://localhost:5173`).
- **`pnpm --filter @hexoflat/api db:push` fails to connect** — Postgres takes a few seconds to become healthy after `docker compose up -d`; re-run once `docker compose -f docker-compose.dev.yml ps` shows it as `healthy`.
- **Playwright can't reach the API** — `global-setup.ts` checks `/health` before anything else and prints exactly which URL it tried; run the suite through `sh scripts/pre-push-e2e.sh`.
