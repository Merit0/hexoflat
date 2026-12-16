---
name: hexoflat-web-state
description: Where state belongs in apps/web — Pinia stores vs composables vs services — plus the target store contract and the ESLint size/complexity ratchet. Use when a task touches apps/web/src/stores/**, apps/web/src/composables/**, apps/web/src/services/**, adds UI state, wires a new mechanic into the frontend, or asks where some piece of frontend logic should live.
---

# State in `apps/web`

This file exists because `world-map-store.ts` grew to 914 lines and 32 actions before the G0–G6 refactor (`docs/refactoring/GOD-CLASS-REFACTORING-PLAN.md`). The rules below are what stops that from happening again.

## The decision table — read this first

| The thing you are adding                      | Where it goes                         |
| --------------------------------------------- | ------------------------------------- |
| A game rule (what is legal, what happens)     | `packages/engine` — **never** a store |
| Reactive state the UI renders                 | Pinia store                           |
| UI-only state (drag, hover, zoom, panel open) | composable, **not** a store           |
| Talking to `localStorage` / API               | `apps/web/src/services/`              |
| Orchestration with animation/timing           | `apps/web/src/services/`              |
| Derived value from existing state             | `computed` in a composable            |

If you cannot place something with this table, that is a signal the feature is under-designed — ask rather than defaulting it into a store.

## The one rule that matters most

> **A new mechanic is written as an engine command. Never as a store action.**

The engine pipeline (`applyCommand` → domain events) is a parallel path that already works. New mechanics do not need to route through a store's action list.

**Signal lamp:** if adding a mechanic requires editing `world-map-store.ts`, stop and reconsider. It almost always means the mechanic is being modelled as UI state instead of as a game rule.

## Target store contract

A Pinia store here is a **read model plus an intent funnel** — a projection of state for the UI and a single entry point for user intent. It is not a domain object. It holds no rules.

Target shape for `world-map-store` (documented in full in Part 6 of `docs/refactoring/GOD-CLASS-REFACTORING-PLAN.md`):

- **Holds:** `map`, `locationKey`, `mapId`, `status`, `revision`
- **Does:** `open()`, `dispatch(command)`, `applyRemote(events)`, `close()` — plus getters
- **Knows about:** engine types + `applyCommand`, a repository port, an event sink. Nothing else.
- **Must not know:** `localStorage`, `router`, `setInterval`, any other Pinia store, or the words "fog" / "combat" / "inventory"

The current stores have not reached this shape. That is expected — the contract is the direction of travel and the acceptance test for new code, not a precondition. **New code should match it; old code is migrated opportunistically when a task already touches that area.** Do not open a standalone refactoring project to reach it.

## Hard bans (ESLint-enforced, so you will get an error, not a review comment)

- No direct `localStorage` in `world-map-store.ts`, `hero-inventory-store.ts` → use `services/persistence/*-storage.ts`.
  - Note: `hero-store.ts`, `user-store.ts`, `ui-settings-store.ts`, `game-events-store.ts` still use it directly by design and are exempt. Do not "consistently" migrate them as a side quest.
- No direct `Math.random()` in those same stores → use the RNG port from `@hexoflat/engine/utils/random`.
- `import-x/no-cycle` is `error` everywhere except the files in `KNOWN_CYCLE_FILES` in `eslint.config.js`. **Never add a file to that list to make an error go away** — it is a record of reviewed legacy cycles, not an escape hatch. A new cycle means the split is wrong.
- `max-lines`, `max-lines-per-function`, `complexity`, `max-depth` are pinned to current measured maximums. If a change trips one, split the code — do not raise the threshold.

## Known trap: extract, then actually wire it up

Three composables (`use-move-preview`, `use-hex-board-sizing`, `use-hex-board-input`) once existed with **zero importers** while duplicates of their logic stayed inline in `hex-world-map.vue` — two divergent copies of the same movement-preview rules, either of which could drift without anyone noticing.

After extracting anything, verify the old call site actually imports it and the inline copy is deleted.

## Other conventions

- Scenes live in `apps/web/src/a-game-scenes/<scene>/components/`. Shared UI in `apps/web/src/components/`.
- Display text goes through vue-i18n (`t()` / `$t()`), not literals. `@intlify/vue-i18n/no-raw-text` is currently enforced only on the three already-migrated files listed in `eslint.config.js`; new components should still follow the pattern.
- `overlay-store` is for genuinely modal things only.
- E2E hooks (`apps/web/src/e2e/`) are gated behind `import.meta.env.VITE_E2E_HOOKS !== 'true'` checked **inline**, so Vite can statically fold the branch away and keep the hooks out of production bundles. Keep the condition inline — do not extract it into a helper.

## Login shell knows no game (Oleh, 2026-12-16)

- Before sign-in the app loads only the shell: `main.ts`, `App.vue`, `router/`, `user-store`, `auth-gateway`, `login-scene`, ui texts. None of them imports a game store, a game service or engine content (`location-key` pulls the whole board catalogue).
- `user-store` is auth only: no hero load, no game reset, no router. The game enters in `game-entry.vue` (route view of `WORLD` and `QUEST_MAP`) through `services/player/game-session.ts` `enterGame()`: content texts (`i18n/content-messages.ts`), hero, camp key in the URL. Sign-out reaches the game through `userStore.$onAction('logout')`.
- Game code navigates through `router/app-router.ts` `appRouter()` and `router/routes.ts`, never `import router from '@/router'` (cycle through the route table). Tests mock `@/router/app-router`.
- Overlays load their component lazily (`base-overlay.vue` registry). Content validation runs in the API at start and in engine tests, never in the browser.
- Check: `vite build --manifest`; the entry chunk holds no engine content and `size-limit` "Main bundle" passes.

## Layout width guards

- The map/hero-board split is `use-game-layout.ts` percentages only. Grid tracks in `hex-world-map.vue` are `minmax(0, var(--…))`, `.map-pane` and `.hero-board-panel` use `contain: inline-size` + `min-width: 0`, and `.hero-board-body` has an explicit `grid-template-columns: minmax(0, 1fr)`. Content wider than a pane is clipped, never stretches the layout. Do not use `contain: layout`/`paint` there (it makes the block the containing block for `position: fixed` descendants).
- Any `display: grid` inside the panel needs an explicit `minmax(0, …)` column; an implicit `auto` column grows to its content.
- Tab labels (`hero-board-panel.vue`) are plain text (no icon/dot); the font scales with the panel via a container query: `clamp(9px, 100cqw / tab-count / 7.5, 20px)`.

## Messages about events (Oleh, 2026-11-14)

Only the general warning system shows messages about any event or refusal: `heroToolStore.setActionMessage(text, icon?, cost?, tone?)` -> `action-alert-banner`. Do not add a local message line to a board or panel (the old `quest-message` is legacy). E2E asserts on the banner.

## Where things live (`apps/web/src/`)

| Folder                          | What                                                                                                                                                |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stores/`                       | Pinia read models and intent funnels                                                                                                                |
| `composables/`                  | UI-only state and derived values                                                                                                                    |
| `services/`                     | API, persistence, orchestration: `world/`, `player/`, `battle/`, `quests/`, `inventory/`, `trade/`, `loot/`, `hero-movement/`, `effort/`, `delves/` |
| `a-game-scenes/`, `components/` | scenes and shared UI                                                                                                                                |
| `render/`                       | PixiJS (skill `hexoflat-render`)                                                                                                                    |
| `locales/`, `i18n/`             | uk and en texts                                                                                                                                     |
| `e2e/`                          | test hooks, e2e build only                                                                                                                          |

## Topics: read on demand

Read only the file of the topic you touch. Paths are relative to this skill.

| Topic                                | File                             | Read when                                                                                      |
| ------------------------------------ | -------------------------------- | ---------------------------------------------------------------------------------------------- |
| World on the server                  | `references/world-server.md`     | you touch world loading, `WORLD_STEP`, travel, actions, ticks, stale answers, effort steps     |
| Active map and tool input            | `references/active-map.md`       | you touch board ownership, `useActiveMapContext`, the tool hex, action dispatch or quest input |
| Battle tab and squads                | `references/battle.md`           | you touch battle UI state, hands, stages, squads on the map, battle collection                 |
| Quest and loot chests                | `references/quests-loot.md`      | you touch chest loot on the client or Treasure Seeker access                                   |
| Camp shop                            | `references/shop.md`             | you touch the shop board, its state, flags, drag or selection card                             |
| Stash and inventory                  | `references/stash-inventory.md`  | you touch the stash board or inventory projection and commands                                 |
| Tokens, dimensions, equipment        | `references/tokens-equipment.md` | you show a token, its dimension, equipment health or Smart Step                                |
| Hero UI, skills, hover card, cursors | `references/hero-ui.md`          | you touch the skill tree, Will readouts, the hex hover card or cursors                         |

## Checklist before finishing

- [ ] No game rule added to a store
- [ ] UI-only state lives in a composable, not Pinia
- [ ] No new import cycle; nothing added to `KNOWN_CYCLE_FILES`
- [ ] Persistence goes through `services/persistence/`
- [ ] Anything extracted is actually imported, and its inline twin is gone
