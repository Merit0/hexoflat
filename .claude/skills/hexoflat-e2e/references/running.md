# Groups, impact selection, pre-push, CI

## Groups and selection

### Groups and tags

Slow-suite split (2026-11-21): scenarios whose latest successful local Allure run
exceeded 30 seconds live in `e2e/slow/<group>/`, retaining their functional
`@<group>` tag. Push runs (`E2E_PRE_PUSH=1`) exclude that folder unless
`E2E_INCLUDE_SLOW=1`; CI/direct full runs include it. Run the dedicated suite with
`pnpm test:e2e:slow` (two workers), or a slow spec through
`E2E_INCLUDE_SLOW=1 sh scripts/pre-push-e2e.sh e2e/slow/<group>/<spec>.spec.ts`.
Impact-map globs include both locations and the map checker resolves the
functional folder below `slow`. Keep faster cases in the regular folder when
splitting a spec. `E2E_ALL=1` selects all groups but does not override the slow
exclusion; combine it with `E2E_INCLUDE_SLOW=1` for a full local push run.

Specs live in `e2e/<group>/` (`auth`, `board`, `camp`, `combat`, `hero`, `shell`). Each file wraps its tests in one `test.describe(title, { tag: ['@<group>'] }, ...)`, so the folder and the tag always agree. `@smoke` is an extra tag on single tests (login, hero movement). Run one group with `pnpm --filter @hexoflat/playwright e2e:group @board` (plain Playwright can adopt a dev server without hooks; prefer `sh scripts/pre-push-e2e.sh --grep @board`).

### Impact selection (`apps/playwright/impact-map.ts`, `scripts/select-e2e*.ts`)

`impact-map.ts` (Zod) lists `global`, `ignore`, `boundaries` and, per group, `roots` + `specs`. `selectE2E(changedFiles, impactMap, depGraph)` is pure; `build-dep-graph.ts` builds the graph with dependency-cruiser. Try it: `pnpm --filter @hexoflat/playwright e2e:select --files <path>...`. Unit tests: `pnpm --filter @hexoflat/playwright test`. A new web feature folder belongs in some group's `roots`; an unmapped file runs the whole suite on purpose.

### Pre-push picks the groups (`.husky/pre-push`)

The hook asks `scripts/select-e2e-cli.ts --pre-push` (stdin = git's ref lines) which files the push changes: existing branch = `remote..local`, new branch = `merge-base origin/main..local`, deletion = nothing, several refs are merged; an unknown remote commit or a missing `origin/main` means the whole suite. It prints the reason per file to stderr and `none` / `all` / `grep:<regex>` to stdout, then runs `scripts/pre-push-e2e.sh --grep "<regex>"`. The selection happens before any typecheck or build. Overrides: `E2E_ALL=1` (whole suite), `E2E_SKIP=1` (skip with a warning; CI still runs everything). `--no-verify` works as always.

CI (`ci.yml`): the `e2e-plan` job runs the same selector on the gating PR (diff `base.sha...HEAD`) and passes `--grep` to `e2e-tests.yml`; pushes to `main` (not `game-dev-vite`) and the nightly schedule run the whole suite (nightly does not deploy Pages). `pnpm run e2e:map:check` (a lint-job step) fails when a test lacks its folder's `@<group>` tag, has an unknown tag, sits outside the group folders, or a group has no spec; it also prints web files no group owns.

E2E runs in CI after lint/typecheck/build/unit-tests pass, and publishes an Allure report with trend history to GitHub Pages on every PR and trunk push.

## Cleaning test users

Each worker registers an `e2e-…` user per run and nothing deletes them. `pnpm --filter @hexoflat/api e2e-cleanup` deletes them (heroes, expeditions, journal cascade): default is users older than 24 h, `--older-than-hours N`, `--all`, `--dry-run`. It is refused in production.
