---
name: hexoflat-e2e
description: The layered, selector-free Playwright architecture in apps/playwright — Feature / Page Object / Component layers, the window.__HEXOFLAT_TEST__ hook, and the banned patterns. Use when a task touches apps/playwright/**, writes or fixes an end-to-end test, adds a data-testid, or when an e2e test is flaky, failing, or needs new UI coverage.
---

# E2E tests

The suite is layered on purpose, and the layers are enforced by ESLint rather than by convention.

## The four layers

```
e2e/*.spec.ts   calls ONLY Feature classes. Never sees `page`, a locator,
                or an `expect` against a locator.
Feature         orchestrates Page Objects into a business flow. Owns no
                locators. Every public method wrapped in `this.step`.
Page Object     represents a route: goto, waitUntilReady, URL assertions.
                Composes Components. Holds no locators.
Component       owns the locators of ONE UI region. The ONLY layer allowed
                to call getByTestId / getByRole / locator().
```

A Component exposes **intent** (`fillUsername`, `openSettings`, `clickTile`) and `verify*` methods built on web-first assertions. It must **never return a Locator** — that leaks locators straight back into the layers above and quietly dissolves the whole structure.

See `apps/playwright/src/framework/base-component.ts` and `apps/playwright/README.md` for the reasoning.

## Banned in `apps/playwright/e2e/**` (ESLint errors)

- `getByTestId`, `getByRole`, `getByLabel`, `getByText`, `getByPlaceholder`, `getByAltText`, `getByTitle`, `locator` — locators belong in `src/components/*.component.ts`
- Any `page.*` access — go through a Feature
- `waitForTimeout` — wait for a real condition instead
- `import { test, expect } from '@playwright/test'` — import from `@fixtures`

If a spec needs something the Feature layer does not expose, **add it to the Feature**. Do not reach down a layer.

## Never duplicate engine logic in tests

Game state and hex geometry are asked of the running app through `window.__HEXOFLAT_TEST__`, implemented in `apps/web/src/e2e/` and enabled by `VITE_E2E_HOOKS=true` in the e2e build only.

This exists so tests never re-implement `packages/engine` logic. If a test needs to know where a hex is, whether a tile is revealed, or what the hero's position is — ask the app, do not recompute it. Extend the test API in `apps/web/src/e2e/create-test-api.ts` rather than duplicating a rule.

State that the real game cannot reach cheaply is granted through hooks, not by clicking: the list is in `references/hooks.md`. Add a hook in `create-test-api.ts` + `test-api.types.ts` instead of writing helper logic in a test.

Keep the `import.meta.env.VITE_E2E_HOOKS !== 'true'` guard **inline** at its call sites so Vite statically drops the hooks from production bundles.

## Flakiness: the trap that already bit this project

`expect.poll()` can pass on a **stale value before a debounce settles it to the buggy one**. A test that polls a value which is written twice — once optimistically, once after a debounce — can go green on the first write and never observe the second.

When asserting on anything debounced or delayed (saves are debounced ~750ms), assert on the settled state, and make sure the condition could not have been satisfied by the pre-debounce value.

Prefer web-first assertions and real conditions (`toHaveAttribute`, `expect.poll` on an app-reported value) over any sleeping.

Waiting for the board specifically: the canvas exposes `data-ready` once `onBoardReady` has fired. Use that, not `onMounted` timing or a fixed wait.

## Running

Run a subset with `sh scripts/pre-push-e2e.sh e2e/<group>/<spec>.spec.ts` (own ports 3101/5273; it starts Postgres only if it was not running and stops only what it started). The script and the Playwright webServer build `packages/engine` first; a direct `playwright test` against a reused web server does not.

Groups, tags, the slow suite, impact selection, pre-push and CI: `references/running.md`.

## Messages about events: only the general warning banner (Oleh, 2026-11-14)

- Every message about an event or a refusal (slots full, no room, not enough Will, loot refused…) is shown ONLY by the general warning system, `heroToolStore.setActionMessage` -> `action-alert-banner`. No board or panel has its own message line for events. E2E therefore asserts on the banner: `ActionAlertBannerComponent` (`campingMap.actionAlertBanner`, `verifyIsVisibleMatching`), exposed to specs through a Feature method (`QuestBoardFeature.verifyWarning`). Never assert on a board-local `*-message` element, and a new refusal needs no local text element. The banner clears itself after ~5 s, so assert right after the action.
- The quest board's `quest-message` / `QuestBoardComponent.verifyMessage` is the old local line (still used by the Seeker run panel specs); do not copy it for new checks.

## Where things live (`apps/playwright/`)

| Path                                             | What                                                       |
| ------------------------------------------------ | ---------------------------------------------------------- |
| `e2e/<group>/`, `e2e/slow/<group>/`              | specs (`auth`, `board`, `camp`, `combat`, `hero`, `shell`) |
| `src/features/`, `src/pages/`, `src/components/` | the layers                                                 |
| `src/fixtures/`                                  | `@fixtures`; `src/api/` talks to the API                   |
| `impact-map.ts`, `scripts/`                      | impact selection                                           |
| `apps/web/src/e2e/`                              | hooks behind `window.__HEXOFLAT_TEST__`                    |

## Topics: read on demand

Read only the file of the topic you touch. Paths are relative to this skill.

| Topic                                  | File                        | Read when                                                                              |
| -------------------------------------- | --------------------------- | -------------------------------------------------------------------------------------- |
| Test hooks and dev grants              | `references/hooks.md`       | you need a game state a test cannot reach cheaply, or a shop/token hook                |
| Groups, impact selection, pre-push, CI | `references/running.md`     | you add a spec or folder, change tags, slow specs, CI or pre-push; also cleaning users |
| Hero on the server                     | `references/server-hero.md` | a spec depends on hero reset, server state or reload                                   |
| Active boards                          | `references/boards.md`      | a spec changes board, map, battle or quest canvas                                      |
| Battle specs                           | `references/battle.md`      | you restore the deleted battle specs                                                   |
| Stash and shop specs                   | `references/stash-shop.md`  | you write or fix a stash or shop spec                                                  |
| Quest and loot specs                   | `references/quests-loot.md` | you write or fix quest board, Seeker or loot chest specs                               |
| Token and equipment specs              | `references/equipment.md`   | you write or fix token or attribute specs                                              |
| Dimension lifecycle specs              | `references/dimensions.md`  | you write or fix a dimension spec                                                      |
| Delve and effort specs                 | `references/delves.md`      | you write or fix a delve or effort step spec                                           |

## Checklist before finishing

- [ ] New locators live in a Component; no Component returns a Locator
- [ ] No engine logic recomputed in test code — asked of `window.__HEXOFLAT_TEST__`
- [ ] Assertions on debounced state cannot pass on the pre-debounce value
- [ ] New Feature methods wrapped in `this.step`
