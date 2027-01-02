# @hexoflat/playwright

End-to-end tests driving `apps/web` (a real browser, real PixiJS canvas) against a real `apps/api` + Postgres. Playwright + a layered Page-Object-style framework + Allure reporting.

This doc is a practical guide: how to run the suite, how to debug a failing test, and how to add a new one. For the "why" behind the architecture, read the comments in `src/framework/base-component.ts` first — they're load-bearing, not decoration.

## Prerequisites

Same as the rest of the repo (see the [root README](../../README.md)):

- `pnpm install` from the repo root
- Docker running: `scripts/pre-push-e2e.sh` starts Postgres if it is down and starts its own `apps/api` with the server fixtures on
- The address of the E2E database in `apps/api/.env.e2e` (see [E2E database](#e2e-database))

Playwright itself starts and stops `apps/web` for you (see [Building the app under test](#building-the-app-under-test-vite_e2e_hooks) below) — you don't need `pnpm run start:client` running separately. A dev server on port 5173 can stay up; a run never uses it.

Install the browser binaries once:

```bash
pnpm --filter @hexoflat/playwright exec playwright install --with-deps chromium
```

## E2E database

Three databases, one owner each:

| Database        | Used by                     | Who changes it                                                             |
| --------------- | --------------------------- | -------------------------------------------------------------------------- |
| `hexoflat`      | the game in development     | you, with `db:push`. No E2E run connects to it                             |
| `hexoflat_test` | `pnpm test` in `apps/api`   | the API tests (`TEST_DATABASE_URL`)                                        |
| `hexoflat_e2e`  | the hook and each local E2E | **each run deletes all data in it**, then applies the committed migrations |

Set it up once. The file is not committed, and the run creates the database when it is missing:

```bash
grep '^E2E_DATABASE_URL=' apps/api/.env.example > apps/api/.env.e2e
```

An `E2E_DATABASE_URL` in the shell wins over the file. There is no default value and no fallback to `DATABASE_URL`.

`apps/api/src/cli/with-e2e-database.ts` owns the database of a run:

1. It checks the address (`e2eDatabaseUrl` in `apps/api/src/db/e2e-database.ts` is the only rule): the database is `hexoflat_e2e`, the host is `localhost` or `127.0.0.1`, the user and the port are present, and there are no URL parameters. `DATABASE_URL` and `TEST_DATABASE_URL` must not name the same database. `PG*` variables are ignored.
2. It prints the database and the host. It never prints the user, the password or the address.
3. It connects, compares `current_database()` with `hexoflat_e2e`, and takes a lock for the whole run. A second run stops here and changes nothing.
4. It deletes the schemas `public` and `drizzle` and applies the migrations in `apps/api/drizzle`. So rows of an interrupted run and tables of another branch never stay.
5. It starts `scripts/e2e-run.sh` (the API, then Playwright) with the same address. When a step before this one fails, the API and Playwright do not start, and the exit code is not 0.

The data of the last run stays in the database until the next run, so you can examine it after a failure.

A schema change without a migration is not visible to E2E: run `pnpm --filter @hexoflat/api db:generate` first.

## Running the suite

There are two runs, both local. CI runs no e2e.

| Run             | Command (repo root)               | What runs                                                                                                 |
| --------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Hook            | `git push` (`sh .husky/pre-push`) | lint, typecheck and the approved list `scripts/pre-push-list.json`; e2e are chosen by id (`E2E-BOARD-01`) |
| Full regression | `pnpm test:all`                   | engine, API, web, Playwright unit, scripts, then every e2e with `--retries=0`                             |

Each supported command goes through `scripts/pre-push-e2e.sh`: the hook, `pnpm test:all` and `pnpm --filter @hexoflat/playwright test:e2e`. A direct `playwright test` is refused, because it has no prepared database. The script starts Postgres if it is down and never stops it. It builds the engine with Turbo, which does not rewrite an unchanged `packages/engine/dist`; a changed engine restarts the dev API once, because the dev stack reads the same folder.

`pnpm test:all` starts Postgres if it is down and stops at once if it cannot. A failed level does not stop the next one. At the end it prints the counts per level, the skipped tests per tag and the failed tests with `file:line`. The JSON reports are in `logs/test-all/<date>/`.

To run or debug one spec, use the script of the hook. It has its own ports (3101 / 5273), so the dev stack stays up. It accepts every Playwright flag:

```bash
sh scripts/pre-push-e2e.sh e2e/board/hero-movement.spec.ts
sh scripts/pre-push-e2e.sh -g "E2E-BOARD-01"
sh scripts/pre-push-e2e.sh --grep @board
sh scripts/pre-push-e2e.sh e2e/board/hero-movement.spec.ts --headed
pnpm --filter @hexoflat/playwright exec playwright show-report   # the last HTML report
```

- **Groups.** A spec lives in `e2e/<group>/` and has exactly one group tag, the name of its folder (`e2e/board/` is `@board`). The hook fails when they differ. The folders are the list of groups.
- **Ids.** A test in the pre-push list starts its title with its id (`E2E-BOARD-01`). The list rules are in `AGENTS.md`, section Tests.
- **Skips.** A skipped test has a tag `@needs-tokens:<squads|portal|drawn|tool|quest>`; ESLint checks it.
- **Workers.** 2, set only in `playwright.config.ts`.
- **Retries.** One, only to film a failure; a test that passes on the retry is still red. `pnpm test:all` uses none.

## Architecture: four layers, one direction

```
e2e/*.spec.ts   → calls ONLY Feature classes.
                  Never sees `page`, a locator, or `expect` on a locator.
Feature         → orchestrates Page Objects into a business flow.
                  Owns no locators. Every public method wrapped in `this.step(...)`.
Page Object     → represents one route: goto / waitUntilReady / URL assertions.
                  Composes Components. Holds no locators.
Component       → owns the locators of ONE UI region.
                  The ONLY layer allowed to call getByTestId/getByRole/locator().
```

This isn't a convention you have to remember — it's enforced by ESLint (see [Guardrails](#guardrails-what-eslint-wont-let-you-do)). A spec that reaches for a locator, or calls `page.goto` directly, fails lint.

There's a second rule ESLint can't enforce, so it has to be enforced by review: **one Feature class = one verb.** A class name encodes an action (`MoveHeroFeature`, `VerifyHeroPositionFeature`, `OpenSettingsFeature`), and every public method on it must start with that same verb — `moveOneStep`, `moveAdjacentTo`; `verifyChanged`, `verifySurvivesReload`. See [Naming Features](#naming-features-one-verb-per-class) below before adding a method to an existing Feature or reaching for a new one.

```
apps/playwright/
├── e2e/                          # tests only — one directory per feature area
│   ├── auth/
│   ├── world/
│   └── i18n/
├── src/
│   ├── framework/                # base classes + the ambient `page` context
│   ├── components/                # *.component.ts — the only place with locators
│   ├── pages/                     # *.page.ts — one per route
│   ├── features/                  # *.feature.ts — business flows, grouped like e2e/
│   ├── fixtures/test.ts           # `import { test, expect } from '@fixtures'`
│   ├── api/register-user.ts       # direct API calls used by fixtures (not UI)
│   └── config/                    # env.ts, test-data.ts, allure.ts
├── global-setup.ts                # fails fast if apps/api isn't reachable
└── playwright.config.ts
```

### Why a spec ends up reading like this

```ts
import { test } from '@fixtures';
import { OpenCampingMapFeature } from '@features/world/open-camping-map.feature';
import { MoveHeroFeature } from '@features/world/move-hero.feature';
import { VerifyHeroPositionFeature } from '@features/world/verify-hero-position.feature';

test('Verify clicking an adjacent tile moves the hero there', async () => {
  await new OpenCampingMapFeature().open();

  const moveHero = new MoveHeroFeature();
  const positionBefore = await moveHero.readPosition();

  await moveHero.moveOneStep();

  await new VerifyHeroPositionFeature().verifyChanged(positionBefore);
});
```

No `page` in sight, no `{ page }` fixture destructuring. That works because Component/Page/Feature classes don't take `page` in their constructor — they read it off an ambient module-scoped variable (`src/framework/test-context.ts`), which an auto-fixture (`bindTestContext` in `src/fixtures/test.ts`) sets before the test body runs and clears after.

This is safe under `fullyParallel: true` specifically because a Playwright **worker is a separate OS process that runs exactly one test at a time** — parallelism buys more workers, never concurrent tests sharing one worker's module state. The one thing that _would_ break it — a hand-rolled `browser.newPage()` used concurrently inside a single test — is banned by the same ESLint pass that enforces the layers.

### Path aliases

Configured once in `tsconfig.json`, used everywhere:

| Alias           | Points to                                                   |
| --------------- | ----------------------------------------------------------- |
| `@framework/*`  | `src/framework/*`                                           |
| `@components/*` | `src/components/*`                                          |
| `@pages/*`      | `src/pages/*`                                               |
| `@features/*`   | `src/features/*`                                            |
| `@fixtures`     | `src/fixtures/test.ts`                                      |
| `@config/*`     | `src/config/*`                                              |
| `@api/*`        | `src/api/*`                                                 |
| `@web-test-api` | `apps/web/src/e2e/test-api.types.ts` (type-only, see below) |

## Driving the PixiJS board: `window.__HEXOFLAT_TEST__`

The board is a canvas — there's nothing in the DOM to query for tile positions, neighbours, or hex distance. Rather than re-implementing that geometry in the test suite (which drifted silently from the real engine math before this rewrite), `apps/web` exposes a small API on `window.__HEXOFLAT_TEST__` that answers those questions using its own engine code.

- **Contract**: `apps/web/src/e2e/test-api.types.ts` — a plain interface, zero imports. `src/config/test-data.ts` and `src/components/hex-board.component.ts` type-import it via the `@web-test-api` alias, so changing its shape breaks `pnpm --filter @hexoflat/playwright typecheck` here instead of silently breaking a test at runtime.
- **Implementation**: `apps/web/src/e2e/create-test-api.ts`, wired up from `hex-world-map.vue`.
- **Only present when `VITE_E2E_HOOKS=true`** — see the next section.

`src/components/hex-board.component.ts` is the only place that calls it (via `page.evaluate`). If you need a new fact from the board, add a method to `HexoflatTestApi` in `test-api.types.ts`, implement it in `create-test-api.ts`, then call it from the component — don't reach for `page.evaluate` anywhere else.

### Building the app under test (`VITE_E2E_HOOKS`)

`playwright.config.ts`'s `webServer` builds `apps/web` with `VITE_E2E_HOOKS=true` and serves that build:

```
VITE_E2E_HOOKS=true pnpm --filter @hexoflat/web run build && \
  pnpm --filter @hexoflat/web exec vite preview --port 5173 --strictPort
```

Without that flag, `installTestHooks()` is a no-op and the whole hook module tree-shakes out of the bundle — a normal `pnpm --filter @hexoflat/web run build` never ships `__HEXOFLAT_TEST__`. Verify it yourself after touching anything in `apps/web/src/e2e/`:

```bash
pnpm --filter @hexoflat/web run build
grep -r "__HEXOFLAT_TEST__" apps/web/dist || echo "OK: no test hooks in the production bundle"
```

Neither this grep nor `pnpm run size-limit` (root `package.json`, checks `apps/web`'s bundle-size budgets) runs in CI today — both are manual checks. Worth running by hand if you touch `apps/web/src/e2e/` or anything `hex-world-map.vue` imports from it.

## Fixtures & test users

`src/fixtures/test.ts` registers **one real user per Playwright worker** (not per test, not one global user) via a direct `POST /auth/register` call (`src/api/register-user.ts`) — no UI involved. That user's session cookie becomes the worker's default `storageState`, so most specs start already logged in.

- `workerTestUser` — the registered `{ username, password, name }`
- Specs that test the login/register/logout flow itself opt out with `test.use({ storageState: { cookies: [], origins: [] } })` at the top of the file (see `e2e/auth/login.spec.ts`)

## Named map locations: `src/config/test-data.ts`

Don't hardcode hex coordinates in a spec or Feature. Add a name to `MapTokens` instead:

```ts
export const MapTokens = {
  starterAxe: { columnIndex: 7, rowIndex: 2 },
} as const satisfies Record<string, TestHexCoordinates>;
```

Features take a `MapToken`, not raw coordinates (`new TakeTokenFeature('starterAxe')`). When the map layout changes, exactly one line here changes instead of a grep-and-replace across specs.

## Naming Features: one verb per class

Every Feature class name is `{Verb}{Noun}Feature`, and **every public method on it starts with that same verb.** `MoveHeroFeature` only ever has `move*` methods; a `verify*` method never lives there, even if it feels convenient to bolt on. This makes the class name alone tell you what a Feature _does_ — no need to open the file to find out whether `moveHero.checkPosition(...)` mutates state or asserts on it.

- **Action Features** (`login`, `move`, `open`, `arm`, `take`, `record`, `burst`, `reload`, `logout`): the verb is the thing being done. `readPosition()` / `readStepsChipText()` are the one sanctioned exception — a `read*` getter that fetches state to drive the next assertion isn't an action or an assertion, so it's allowed to live alongside the action methods rather than needing its own class.
- **Verify Features** (`VerifyHeroPositionFeature`, `VerifySessionFeature`, `VerifyAuthApiFeature`, ...): every method is `verify*`, grouped by the _business entity_ being checked, not by which spec happens to call them. `VerifySessionFeature` covers cookie persistence _and_ the post-logout refresh check, because both are really "what does the session look like" — not because they're used from the same test. Before creating a new `Verify*Feature`, check whether an existing one already owns that entity.
- **Helpers that aren't business logic** (a private `readSessionCookie()` used only to build an assertion, per-instance state like `RecordSessionRequestsFeature`'s recorded statuses array) stay `private` inside whichever class needs them. Privacy is what keeps them out of the "does every public method match the verb" check — they're implementation detail, not part of the class's contract.

Concrete split from a single refactor, for calibration: `AuthApiFeature` (one class mixing `burstLogin` + `verifyEveryStatusIs` + `startRecordingSessionRequests` + `verifySessionRequestsAllSucceeded`) became four — `BurstLoginFeature.burst()`, `RecordSessionRequestsFeature.record()`/`.readStatuses()`, and `VerifyAuthApiFeature.verifyAllStatusesAre()`/`.verifyStatusCountEquals()` (the last one reused by both action classes). `GatherResourceFeature` (`armHandTool` + `take` + four `verify*` methods) became `UseHeroToolFeature.use()`, `VerifyInventoryFeature`, `VerifyMapTileFeature`, `VerifyToolActionFeature`, and `TakeTokenFeature.take()`.

An action Feature is also allowed — encouraged, even — to _compose other action Features_ internally when the thing it represents is one atomic real-world user action made of several lower-level steps. `TakeTokenFeature.take()` is the example: picking up an item means walking next to it and equipping the HAND tool first, so `take()` calls `MoveHeroFeature.moveAdjacentTo()` and `UseHeroToolFeature.use()` itself rather than making every spec re-sequence all three by hand. Both composed Features stay fully usable on their own; `take()` just spares a caller from restating "and obviously you have to walk there and equip the tool first" at every call site. The nested `this.step(...)` calls still show up as a step tree in the Allure report (see [Reporting](#reporting-allure)), so the composed steps stay visible — they just aren't the caller's problem to sequence.

A constructor argument is also how a Feature stays generic without exploding into one class per variant: `UseHeroToolFeature(tool: Tool)` (`src/config/hero-tool.ts`) mirrors the engine's `THeroToolKey` union as a proper enum, so `new UseHeroToolFeature(Tool.HAND).use()` reads as "use this specific tool" rather than a one-off `armHandTool()` that only ever meant HAND. Only `Tool.HAND` is actually reachable today — the class throws a clear error for the others rather than silently no-oping, since equipping AXE/PICKAXE/SWORD/SHIELD needs the inventory's drag-and-drop equip flow, which this suite doesn't drive yet.

## Adding a new test

Work top-down, one layer at a time:

1. **Component** (`src/components/*.component.ts`) — does a component already own the UI region you need? If not, create one extending `BaseComponent`. Locators are `private get`ters; public methods are either an action (`clickX`) or a `verify*` assertion built on a web-first `expect`.
2. **Page** (`src/pages/*.page.ts`) — does the route already have a Page Object? If not, create one extending `BasePage`, composing the Components that live on that route.
3. **Feature** (`src/features/<area>/*.feature.ts`) — write the business flow as a class extending `BaseFeature`, following [Naming Features](#naming-features-one-verb-per-class): one verb per class, action methods separate from `verify*` methods. Wrap every public method in `this.step('...', async () => { ... })` — this is what makes the Allure report and the video captions readable (see [Reporting](#reporting-allure) below).
4. **Spec** (`e2e/<area>/*.spec.ts`) — call Features. At least one `verify*` call should be visible directly in the test body — don't bury every assertion three files deep, a reviewer should be able to tell what's being checked without opening the Feature.

## Guardrails: what ESLint won't let you do

Enforced repo-wide in `eslint.config.js` (`E2E_TEST_FILES` / `E2E_FRAMEWORK_FILES` blocks):

- **`e2e/**`**: no `getByTestId`/`getByRole`/`.locator(...)`, no direct `page.*` access, no `waitForTimeout`, no importing from `@playwright/test` (use `@fixtures`).
- **Everywhere in this package**: `@typescript-eslint/no-floating-promises` is an error — a forgotten `await` on an assertion doesn't fail the test, it makes it silently, permanently green.

Run it directly:

```bash
pnpm --filter @hexoflat/playwright run lint
pnpm --filter @hexoflat/playwright typecheck
```

## Reporting (Allure)

Local runs keep raw Allure results for the latest run in `test-results/allure-results/`.
Generate and open the HTML report:

```bash
pnpm --filter @hexoflat/playwright run report:allure:generate   # needs a JVM — see below
pnpm --filter @hexoflat/playwright run report:allure:open
```

When using Playwright's `--output <dir>`, generate the report from that directory:

```bash
pnpm --filter @hexoflat/playwright run report:allure:generate:from <dir>/allure-results
```

Reporting metadata is configured in `src/config/allure.ts`:

- **Environment info** (web and API URLs) — shown in the report's Environment widget.
- **Failure categories** — separate "the API wasn't running" / "the board never rendered" / "hero movement got stuck" from genuine product-behaviour failures, so a red run from broken infrastructure doesn't read as a game bug. If you add a new kind of infrastructure failure with a distinctive error message, add a pattern to `SPECIFIC_FAILURE_PATTERNS` in `allure.ts` rather than letting it fall into the catch-all "Product defect" bucket.
- **`test.step`** — every `BaseFeature.step(...)` call becomes a step in the Allure tree and, with `video.show.test.level: 'step'` (in `playwright.config.ts`), a caption burned onto the failure video. For a canvas game this is often the only way to see what a click was trying to do — which is why wrapping Feature methods in `this.step` isn't optional.

`allure generate` needs a JVM (Java 17+). If you don't have Java locally, use the plain Playwright HTML report instead (`playwright show-report`) — it needs no extra tooling and is generated on every run regardless.

## Debugging a failing test

- **Trace** — recorded on the first retry. Local traces keep actions, DOM snapshots and network events. Open a trace with:
  ```bash
  pnpm --filter @hexoflat/playwright exec playwright show-trace test-results/<test-dir>/trace.zip
  ```
- **Video** — recorded on the first retry, with action and step captions.
- **Screenshot**: `only-on-failure`, attached automatically.
- **UI mode** (best for local iteration): `sh scripts/pre-push-e2e.sh --ui`.

## CI

`ci.yml` runs no e2e. It runs audit, lint, typecheck, build, unit, API and migration jobs, then deploys `apps/web` to GitHub Pages when they are green.

## Troubleshooting

**`E2E database refused: …`** — the message names the reason, and nothing was changed.

| Reason                                 | What to do                                                                  |
| -------------------------------------- | --------------------------------------------------------------------------- |
| `E2E_DATABASE_URL is not set`          | create `apps/api/.env.e2e` (see [E2E database](#e2e-database))              |
| `the database must be hexoflat_e2e`    | correct the address; no other database name is accepted                     |
| `the host must be one of …`            | use the local Postgres of `docker-compose.dev.yml`                          |
| `has parameters …`                     | delete everything after `?` or `#`                                          |
| `DATABASE_URL also names hexoflat_e2e` | unset that variable in the shell; the dev API must not use the E2E database |
| `another E2E run uses hexoflat_e2e`    | wait until the other run ends, or stop it with Ctrl+C                       |

**`The E2E database is not prepared`** — Playwright or `scripts/e2e-run.sh` was started directly. Use `sh scripts/pre-push-e2e.sh`.

**`Failed query: …` with `Cause: …`** — a committed migration failed. The cause is the PostgreSQL error.

**`E2E port … is busy`** — another run is active, or a run was killed with `kill -9` and its API stays up. Find it with `lsof -nP -iTCP:3101 -sTCP:LISTEN`.

**`window.__HEXOFLAT_TEST__ is missing`** — the build has no `VITE_E2E_HOOKS=true`. Run through `sh scripts/pre-push-e2e.sh`, which always builds its own.

**`apps/api is not reachable at .../health`** — `global-setup.ts` fails the whole run fast rather than letting every test time out individually. Run through `sh scripts/pre-push-e2e.sh`, which starts both.

**A test hangs waiting for hero coordinates / board readiness** — check `apps/api`'s logs first; a 500 on `/auth/register` (e.g. a schema change without a migration) surfaces here as a timeout, not as the real error, because it happens inside a worker fixture rather than the test body.
