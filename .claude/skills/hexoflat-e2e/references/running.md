# Groups, runs, pre-push, CI

## Groups and tags

Specs live in `e2e/<group>/`. Each file wraps its tests in one `test.describe(title, { tag: ['@<group>'] }, ...)`. A test has exactly one group tag, the name of its folder; `groupTagProblems` in `scripts/pre-push-list.mjs` checks it in the hook. The folders are the list of groups; a new group is a new folder. There is no fast and slow split.

## Two runs, both local

- Hook (`sh .husky/pre-push`): lint, typecheck, then `scripts/pre-push-list.json`, the only list; its rules are in AGENTS.md, section Tests. `scripts/pre-push-list.mjs` has four commands: `check` (listed files, ids and group tags, before lint), `unit`, `e2e-grep` and `e2e-passed` (reads `apps/playwright/test-results/results.json`). `E2E_SKIP=1` skips the browser run after the unit tests.
- Full regression (`pnpm test:all`, `scripts/test-all.mjs`): engine, API, web, Playwright unit, scripts (`scripts/*.test.mjs`), then every e2e with `--retries=0`, without the Turbo cache. It stops before the tests when Postgres is not available. `CI=1` is set only for the API level, so a missing test database fails there. JSON reports: `logs/test-all/<date>/`.

One spec: `sh scripts/pre-push-e2e.sh e2e/<group>/<spec>.spec.ts`; one group: `--grep @board`. It accepts every Playwright flag. A direct `playwright test` is refused; `test:e2e` runs the script.

The worker count (2) and the retry (1, only to film a failure) are only in `playwright.config.ts`. The tests of both scripts run in `pnpm test`.

CI (`ci.yml`) runs no e2e. `build-pages` needs the lint, typecheck, build, unit, API and migration jobs.

## Database of a run

`scripts/pre-push-e2e.sh` (ports, build, Postgres) starts `apps/api/src/cli/with-e2e-database.ts`, which owns `hexoflat_e2e` and starts `scripts/e2e-run.sh` (units of the hook, API, Playwright). The owner checks `E2E_DATABASE_URL` (shell, then `apps/api/.env.e2e`), takes an advisory lock for the whole run, deletes the schemas `public` and `drizzle` and applies the committed migrations. The only rule of a safe address is `e2eDatabaseUrl` in `apps/api/src/db/e2e-database.ts`. A schema change needs `db:generate`, because `db:push` never reaches this database. Setup and refusals: `apps/playwright/README.md`, section E2E database.

It uses the migrator of `drizzle-orm`, not `drizzle-kit migrate`: outside a terminal the second one fails with code 1 and no reason.

## Old test users in the dev database

Runs before QA-01A registered `e2e-…` users in `hexoflat`. `pnpm --filter @hexoflat/api e2e-cleanup` deletes them (heroes, expeditions, journal cascade): default is users older than 24 h, `--older-than-hours N`, `--all`, `--dry-run`. It is refused in production. Run it only when Oleh asks.
