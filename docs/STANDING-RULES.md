# Standing rules by area

Read the section of the area you touch. Rules come from the old `CLAUDE.md` (commit 1a6185dd) and are kept word for word. `AGENTS.md` is stronger where they differ; a later rule of Oleh replaces an earlier one. More rules: the skills and `docs/PROJECT-STATUS.md`.

## Stack

- Monorepo: pnpm workspaces + Turborepo
- Frontend (`apps/web`): Vue 3 + TypeScript + Vite
- UI state: Pinia
- Server state: TanStack Query
- Board renderer: PixiJS
- Game engine: `packages/engine` — pure TypeScript, zero dependency on Vue, browser APIs, NestJS, or the database
- Backend (`apps/api`): NestJS + Fastify adapter
- API: REST + WebSocket
- Database: PostgreSQL
- ORM: **Drizzle** (decided 2026-07-29 — TS/SQL-first, fits the Zod-heavy style already in the repo; not Prisma)
- Validation: Zod
- Auth: **custom lightweight JWT auth in NestJS** (decided 2026-07-29 — not Keycloak/Auth0, revisit only if the project goes multi-org/enterprise)
- Asset storage: S3-compatible
- Testing: Vitest (unit) + **Playwright** (e2e, decided 2026-07-29 — not Cypress; better fit for multi-tab/WebSocket drop-in/drop-out co-op scenarios)
- Deployment: Docker (`apps/api`), GitHub Pages (`apps/web` static build)
- Observability: OpenTelemetry + Sentry

## Architecture

- All game-state changes happen through validated commands (Zod) and produce domain events. No mutating game state outside this pipeline.
- `packages/engine` must stay importable with zero Vue/browser/Nest/DB dependencies. If a change to engine code requires one of those, it belongs in `apps/web` or `apps/api` instead.
- Content (heroes, ability cards, enemies, items, statuses, maps, scenarios) is data-driven, validated with Zod, versioned, and kept separate from runtime game state.
- Architecture must support single-player and drop-in/drop-out co-op: joining an active scenario, transferring control of an existing hero, reconnecting, state sync, snapshots, save/load, replay.
- Shared game state and components across desktop/tablet/mobile, with platform-specific layouts/interactions layered on top — not forked implementations.

## Delves and boards

- Zero Will is never a defeat and never closes a delve (R23; at 0 Will the hero moves by effort steps, `progress.effort` with the answer stays on the server); an entry needs only its price and never asks about low Will; the entrance hover card only shows `recommendedCapacity` (R24 removed 30.11.2026).
- Nothing but `createDelveWorld` builds a cave for play; `POST /player/world/ensure` for `cave` without an open delve answers 404 `NO_WORLD`.
- Run SQL migration `0009_retire_shared_caves.sql` by hand on a `db:push` database (optional cleanup of orphan caves).
- **Delves:** This supersedes every older text about sealing, `sealedUntil`, `respawn-schedule`, `SHARED_CAVE_PROFILES`, exhaustion and fresh dungeons.
- Only `ENTER_DELVE` (level 1) and `DESCEND_DELVE` (next level, first arrival) create a delve level, from the profile of the entrance; `LEAVE_DELVE` and `ASCEND_DELVE` are free (R25); death closes the delve for `cooldownDays`.
- Opening a delve pins the server-side recipe data, parameters, pipeline version and entry puzzle. Loading a built level uses its stored board. Progress v17 requires each delve record to carry that plan. Pipelines 1–3 reproduce boards from pinned recipes and parameters.
- Before boss victory and while the entry puzzle has no wrong guess, a Return Scroll outside battle keeps the delve `OPEN` for a return to the saved level and hex. A confirmed scroll during an active delve battle triggers `WORLD_PORTAL_FLEE`, keeps current hearts, closes the delve for `cooldownDays` and releases its levels. Outside a delve, battle still blocks the scroll.
- Closing a won boss battle reveals the free exit portal. Leaving the delve afterward through the portal, the level 1 exit or a Return Scroll closes it with `BOSS` for `cooldownDays` and releases its levels.
- On every map a step stops in the first zone of a token with `watcher: true`, including an effort step. The token radius applies through fog, and one battle includes all watchers covering the hex. The generation buffer in `CHECKS:zones-clear` protects arrivals and gates.
- A guarded cave chest starts one battle with its living guards. Open it after victory to take the key into the bag. Entering the locked descent uses this level’s key, and closing the delve removes unused keys.
- The delve simulator measures nominal costs and reports calibration proposals. REQ-DELVE-018 checks each profile's accepted `willTarget` on 500 seeds and repeats the north and south A5 outlier samples. Changing the accepted thresholds is Oleh’s decision.
- REQ-BOARD-008 measures each legal arrival. Among routes with the fewest steps, it uses the lowest nominal cost for distinct squads. A locked descent includes OPEN and continues from the chest hex.
- Hidden board objects block movement and stay on the server. Fog can lift while the object stays hidden. Only internal board effects can reveal it.
- Fresh delves start their profile’s entry puzzle on the held level after ENTER. Finishing the secret path opens the descent after all correct choices. A wrong guess keeps the route going to a voluntary fight with a squad that has `watcher: false`. Leaving after a wrong guess through the exit or Return Scroll closes the entrance for the cooldown. Only visible numbers reach the client.
- **Delve access** in dev Settings saves map-wide and per-entrance content rules. A disabled surface entrance refuses ENTER before Will or level generation. The block is separate from the hero’s cooldown and leaves existing levels, exits and Return Scroll travel available.
- **Dev settings** can reset all delves of the current hero, clearing saved levels and entrance cooldowns. A hero underground returns to camp. The server requires the dev fixture flag.
- A game day ends only after 500 spent Will, every reason counts; UTC midnight, 5 quests and 3 caves no longer end a day. Will capacity is at most 500.
- A cave entrance in a drawing needs `overrides.delveProfileId` (`construction.delveProfileId`)
- A static board is saved as player state on top of its drawing (S3): a changed drawing reaches old saves, the player's changes stay, a change to a token no longer drawn is dropped with a warning, a blocked hero moves to the nearest open hex. A `CONTENT_VERSION` bump never resets a static board. Only a legacy full-format save with an old `drawingHash` is rebuilt (REQ-BOARD-012).
- **Board generator:** each piece and `TERRAIN` entry needs a `tableRule` and a test title with `STAGE:id`
- The board catalog, generator and dev model save validate recipes against the same stage registry. Delve profiles validate the entry, cave and boss roles with the profile's own generation parameters.
- Board pipeline v3 accepts stable `streamId` values per stage and piece kind. The server records the original board hash and attempt results with the world. The authenticated dev diagnostics route sends reason codes and excludes seeds, coordinates and raw reasons.
- Delve profiles choose all three recipes, squad placements and the optional chest guard. The simulator can take a drawn entrance and an explicit camp route for that surface.
- **[`WORLD-MAP-BOARDS-PLAN.md`](./WORLD-MAP-BOARDS-PLAN.md):** Part 2 of the plan records how the current map/portal/persistence code works; read it before touching map code.
- **Gate arrival:** normal WORLD gate travel selects a free hex beside the destination map's configured entry object; it never restores the hero's last exploration/quest-marker position. Return Scroll portals retain their own linked return coordinates.
- **Board seams (REQ-BOARD-013):** two touching boards draw their shared edge line identically; every open cell on it is a `>` exit with ground behind it on both boards. Stepping onto any passage hex lands on the hex straight past the same hex on the next board (`seamArrivalHex`), and the left board keeps the hero just behind his exit.
- every branch on a board kind is a `switch` with `assertNever`

## Tokens, dimensions, equipment

- **Vocabulary:** `dimension` = world, `tokenType` = Spark/Idol/Gloom/Alien (`ETokenType`), `tier` = base/unique (token field `tier`), `light` = glow; drops use `DropContext { tokenType, mapTier }` (`dropContext`, `rewardDropContext`).
- the word `origin` is free for `hero.origin` (DA6), except the persisted `QuestRun.field.origin`.
- **Sprites:** Fallback is chosen when a token is drawn and never saved (O10): `token.sprite` is an own key or `null` on a base token, absent on a unique; `resolveTokenSprite` is the only resolver
- `pnpm sprites:coverage` lists the missing art.
- **Item sprites (`apps/web/public/hex-assets/items/`):** `pnpm tokens:manifest` validates them and writes `packages/engine/src/tokens/sprite-manifest.ts`
- **Attribute keys (`crit`, `focus` deleted):** there is no read-time key translation (Oleh: no such utils).
- AG7 (power-based price and name) only on request.
- a stat has one scope for every attribute, implemented or not. Weapon-only crit tests use `NO_BASE_CRIT_RULES`.
- tests read prices from the token (`priceOf`/`sellPriceOf`), never a constant.
- **Secrets:** no token id carries a seed (factory refusal `SOURCE_ID_CONTAINS_SEED`)
- **Secrets:** grave contents roll from `BattleState.tokenSecret` (required; `graveLootSource`, stream `loot:grave:<mapId>.<battleId>:<q,r>`), never from the public battle seed
- **LG5e:** Steps 4–5 (delete the hand-written sword/shield/axe/pickaxe definitions + a guard test) are blocked: engine inventory/equip/tool/battle rules and the API seed presets still read them (list in the plan journal); waiting for Oleh's decision.
- **LG5d:** `coinPrice` stays on the four definitions: removing it breaks R-Q-12 under the D4 ranges, waiting for Oleh.
- **Token sources:** always use `tokenSourceIdOf` to encode individual segments without collisions.
- Normal gear grants require explicit `TokenSupply` (saved tokens or a server-secret mint); `devTokenMint` is only for explicit DEV/fixture callers.
- **Equipment attributes:** every `display.icon` must be an `ICON_PATHS` name (web `attribute-icons.test.ts`, EA-16b).
- **Loot economy (`content/loot-economy.test.ts`):** Any new table or price change must keep that test inside its band.
- **Attributes (Oleh, 2026-11-21):** Do not expand the generator; audit/fixes only.
- **Attributes:** Do not add another Wisdom effect as A06.
- Focus scheduling (2026-11-20): implement the distinct future Focus attribute last, as A16 after A07–A15 and before the final generator audit. Its mechanic and key remain undecided. Next remains A07 Trade.
- Equipment scope correction (2026-11-20): implement attributes only for weapons, shields, armor, boots, gloves and helmets for now. Attributes exclusive to other item types wait until those types enter the game. A07 Trade is deferred with rings; its uncommitted implementation was removed. Preserve completed A05 Wisdom and legacy compatibility. This supersedes the earlier “next A07 Trade” note and does not enable disabled item types.

## World and server

- **Server projections:** Build new projections as `projectAggregate({ ...loaded, revision, state })` so the seed travels.
- A hero with `presence: null` (new hero) may enter only the camp; API tests move the hero with `placeHeroIn` (`world-test-support.ts`), web tests with `fakeStandIn(location)`.
- **Expedition documents:** only 3 MB per document remains
- **Expedition documents:** reintroduce key-count and total-size limits if keys become dynamic
- `updateBoardSnapshot` reduces server replies for the held board. `swapActiveMap` installs the snapshot and owns writes to `snapshot`, `descriptor`, `currentMapId`, `currentLocationKey` and `worldLoadError`.
- Rule "drop the render, never the server's effect": an accepted step/action/travel/crossing/portal answer for a map no longer shown goes to `keepStaleAnswer` (caches travelled documents, `reportStaleAnswer`), and `use-presence-route` stops the hand and runs the held-map recovery once.

## Quests

- Saved domain state can coexist. `useActiveMapContext` owns the active hero position and world/quest object lookup; battle coordinates use `battleHexToOffset`. The host starts/stops the world loop; loading a world must not start it.
- Quest entrance bindings belong to `ServerWorld.questEntrances`, never `IBaseHexobject`; preserve object IDs through save and load.
- **Quest code ([`Q0-AUDIT.md`](./quest-board/Q0-AUDIT.md)):** read §11 (where quest state and commands go: `QuestRun` inside `ServerWorld`, one `WORLD_QUEST` command, `treasure-field` as a DUNGEON location) and §13 (conflicts K1–K12 between the plan and the server-held world) before any quest code.
- **The QUESTS tab in the hero panel is gone (Oleh, 2026-11-12): the quest board opens only from the board hex, like the Book of Will.**
- Row commands and drag use the instance ID. Artwork, rule localization, and completion counts use the template ID.
- **Quest texts (`quest.<id>.rule`, `quest.<id>.how`):** Both keys are per quest id and registered in `questLocaleKeys()`; a new quest needs both in en and uk.
- **Seeker UI:** never inspect the hidden trail to reveal mistakes early.
- **Quest board audit ([`QUEST-BOARD-AUDIT.md`](./quest-board/QUEST-BOARD-AUDIT.md)):** Still open from that plan: `REQ-QB-011` / `REQ-QST-034` ids in test names, an API test that the `quest:result` JSON holds no secrets.

## Will, shop, hero

- **Hex action `willCost`:** the engine reads it from content, never from the command payload
- **Shop `coinPrice`:** every price divisible by 20 since 2026-11-11 so 10/20/25/50% discounts stay whole coins
- **Shop:** `sellRate: { num: 2, den: 5 }` in integers only
- **Hands are equal (Oleh, 2026-11-24):** a sword, a shield and any hand item fit either hand (`resolveEquipCompatibility`), so they can be swapped between `eq:weapon` and `eq:shield` (two swords or two shields too), and they work the same in both. `slot` in item-types is only the home slot (the tooltip compares with the worn item of the same home slot in either hand). Attack on the Hero tab is the stronger hand. A refused inventory drag shows `stash.error.*` in the action banner (`moveBySlot` returns the reason). The map tool hex keeps the hand chosen by USE: a non-hand tool replaces the hand on an equal priority only when the hex offers an action (`tool-hex-tile.vue`). E2E: `e2e/hero/swap-hands.spec.ts`, plus either-hand cases in `equipment-block` and `equipment-crit`. This supersedes the fixed hand slots of D22 and the inventory migration.

## UI and flags

- The «Board (dev)» panel is hidden unless `VITE_DEV_BOARD_PANEL=true` in a dev build (`composables/dev-board-panel-flag.ts`).
- Its Delves tab opens on the active entrance profile and runs 100 or 500 synthetic seeds in a dev-only worker.
- Synthetic preview generates into its own panel with its own seed and draft. Server diagnostics read the held `mapId` with `HEXOFLAT_DEV_BOARD_DIAGNOSTICS=1` on the API. The panel is excluded from production.
- **Hex hover card:** (2026-11-24, Oleh: gear on a map shows only its name, description and token type; the weapon headline, gear stats, kind, dimension and actions below no longer apply to gear)
- The global `button` style adds `padding: 0.55rem 1.1rem`, so small icon buttons must set `padding: 0`.
- Flag `VITE_SEEKER_QUESTS` (default on outside production).
- **Cursors:** Rules are in the `hexoflat-web-state` skill (Cursors).
- **Trade tab feature flag (2026-11-12):** the Trade tab is locked by default (ice-blue padlock instead of the swap icon, not clickable, tooltip «Trade is not available yet», a locked tab is left for Goods). It opens when `VITE_SHOP_TRADE_TAB=true` (the e2e build sets it in `apps/playwright/playwright.config.ts`) or when the Settings checkbox `settings-trade-tab-checkbox` (visible in every build, off by default) (`ui-settings-store.tradeTabEnabled`, localStorage) is on. Logic: `composables/use-trade-tab-flag.ts` (`useTradeTabEnabled`, `leaveLockedTradeTab`); the server commands exist regardless, the flag only gates the UI.
- **Free shop refresh flag (2026-11-11):** a dev-only checkbox in Settings (`ui-settings-store.freeShopRefresh`, localStorage, shown with `import.meta.env.DEV` like the other dev buttons). While on, `SHOP_REFRESH` is sent with `free: true` and `expectedPrice: 0`; the server honours it only when `devGrantAllowed` (the e2e-fixtures flag, set by `start:dev`), otherwise `FREE_REFRESH_NOT_ALLOWED`. A free refresh spends no Will and does not raise the doubling counter. `previewRefresh` takes the flag as a parameter (it stays pure).

## Battle and squads

- **Lost battle left open (2026-11-10):** the LEAVE BATTLE button stays the normal way out of a lost battle, but a hero who fell and quit or crashed before pressing it is sent home on his next login: `WorldService.settleDefeat` (called by the `/player` gateway before the hero snapshot) closes an ended `defeat` battle like the `close` command (respawn at camp, fresh dungeon). A won or running battle is left alone.
- **[`BATTLE-SYSTEM-PLAN.md`](./BATTLE-SYSTEM-PLAN.md):** Decisions D1–D6 (plan §0b): no `CONTENT_VERSION` bump, half-hearts inside battle, hands = `weapon`/`shield` slots, no dice, the plan overrides the mechanics catalogue, no manual browser checks by Claude.
- **Squads ([`B6B-SQUADS-AS-TOKENS-PLAN.md`](./battle-system/B6B-SQUADS-AS-TOKENS-PLAN.md)):** on any map there are only hexobject tokens.
- **Squad action:** dragging the hand or sword onto it shows ATTACK in the tool hex (one top-priority action per tool hex — Oleh's atomic-actions rule; SCOUT exists in the engine at lower priority)

## Render and lint

- every ticker listener in `apps/web/src/render` is added through `subscribeTicker` (`render/ticker-subscription.ts`)
- `render/ticker-guard.test.ts` fails on a direct `ticker.add`/`addOnce` anywhere else in `render/`.

## E2E and CI

- E2E-тести шарові й селектор-вільні. `apps/playwright/e2e/**` викликає **тільки** Feature-класи: ніяких локаторів, ніякого `page`, ніякого `waitForTimeout` (це enforced ESLint-ом, не домовленістю). Локатори живуть виключно в `src/components/*.component.ts`. Стан гри та геометрію гексів тести питають у застосунку через `window.__HEXOFLAT_TEST__` (`apps/web/src/e2e/`, вмикається `VITE_E2E_HOOKS=true` тільки в e2e-збірці) — жодного дублювання логіки `packages/engine` у тестовому коді. Деталі й «чому» — `apps/playwright/README.md` і коментарі в `src/framework/base-component.ts`.
- A full hero cannot start the Book of Will, so e2e lowers Will with `setWill` first.
- E2E: run through `sh scripts/pre-push-e2e.sh <spec>`, plain `playwright test` adopts a dev server without hooks.
- **E2E slow suite (2026-11-21):** 23 active scenarios whose latest successful local Allure run exceeded 30 seconds moved to `apps/playwright/e2e/slow/<group>/`. Default push checks exclude this folder; `pnpm test:e2e:slow` runs it with two workers, and `E2E_INCLUDE_SLOW=1 pnpm test:e2e:push` includes everything. CI and direct full Playwright runs retain both suites. Functional tags and impact selection cover both locations. Details: `apps/playwright/README.md`.
- E2E is grouped by feature (`apps/playwright/e2e/<group>/`, tags `@auth @board @camp @combat @hero @shell`, `@smoke` on single tests). `apps/playwright/impact-map.ts` + `scripts/select-e2e*.ts` pick the groups a diff affects: Until BOARD-AUDIT, pre-push uses the board-hero gate in `scripts/board-hero-gate.json` (`E2E_ALL=1` runs all Playwright tests, `E2E_SKIP=1` skips Playwright). The gating PR selects by impact in the `e2e-plan` job. Pushes to `main` and nightly run everything. Plan: `docs/e2e/e2e-impact-selection-plan.md`; new feature folders must be added to a group's `roots`, `pnpm run e2e:map:check` guards the tags.
- CI (`.github/workflows/ci.yml`) runs lint + typecheck + test + build (parallel), then e2e (gated behind all of those passing), then deploys `apps/web` + the Allure report to GitHub Pages — one sequential pipeline, on every PR (any target branch) and on push to `main`/`game-dev-vite`. It used to be two separate workflows that each ran their own e2e job; merged 2026-08-12 because that duplicated the most expensive job and caused runner queueing on every PR.

## Workflow

- **Messages about events** (refusals, warnings, results of an action) are shown only by the general warning system (`heroToolStore.setActionMessage` → `action-alert-banner`), never by a board-local message line; e2e asserts on the banner (`QuestBoardFeature.verifyWarning`).
- **Abstract logic is implemented once and reused on every map and for all content** (Oleh, 2026-11-15): hand take/open, the tool hex working state and its timing/animation, refusal texts. Never build a board-specific copy; extract the shared piece first. Known debt: the working state and `durationMs` pause live in world `tool-hex-tile.vue`, the quest field has a copy (`quest-hand-duration.ts` + `actWithTool`) and the battle collection has none.
- **A hexobject is never used by clicking it** (chest, stack, grave, book): only the tool hex acts on it; a click on an empty hex only walks. E2E presses `tool-action-button`.

## Design research

- Original cooperative tactical fantasy game: turn-based combat on a hex-grid map, card-based character abilities, progression, scenarios, persistent campaign.
- Inspired by general tactical dungeon-crawler concepts (including Frosthaven), but must not copy its names, characters, story, texts, artwork, terminology, balance, or other protected content. All mechanics, worldbuilding, classes, enemies, abilities, scenarios, and visual assets must be original.
- [`docs/design/gloomhaven-frosthaven-scout-report.md`](./design/gloomhaven-frosthaven-scout-report.md) (2026-07-24) is a scout report on Gloomhaven/Frosthaven mechanics, UX, and player/community feedback — what to keep as a principle, what to avoid copying, and concrete UX patterns (intent → preview → confirm → explained result, rule trace, AI intent overlay, complexity budgets, drop-in/drop-out multiplayer model). It's design inspiration, not a spec, and must not be a source of copied names/text/art/balance (see the IP constraint above). Consult it before designing new mechanics, cards, scenarios, or campaign/meta systems — especially before tackling the combat design gap noted above, since that report's "Phase 1 — Combat vertical slice" is exactly that unresolved piece.
- [`docs/design/tactical-coop-dungeon-crawler-scout-report.md`](./design/tactical-coop-dungeon-crawler-scout-report.md) (2026-08-05) broadens the research beyond one game family: 15+ top coop/solo tactical dungeon crawlers (Descent, Massive Darkness 2, Kingdom Death: Monster, Too Many Bones, Tainted Grail, Middara, Sword & Sorcery, Mansions of Madness, Zombicide, Imperial Assault, Arkham Horror LCG, Sleeping Gods, D&D Adventure System, and others), broken down by hero movement, combat/initiative/AI, crafting/itemization, dungeon/exploration generation, skill trees/hero progression, and quest/campaign/journey structure. Section 10 synthesizes a proposed original Hexoflat model combining elements from ≥2 independent sources per subsystem — same rule applies: design inspiration only, never copy names/text/art/exact formulas.
- Add future scout/research docs to `docs/design/` and reference them here.

## Roadmap

- **First public release checklist (2026-11-12, Oleh):** [`docs/release/FIRST-RELEASE-CHECKLIST.md`](./release/FIRST-RELEASE-CHECKLIST.md) — release scope (MUST vs later), roadmap (R0 → foundation → close the loop → first 10 minutes → S1/S2 → R1 → R2) and the R0 audit of every feature against the code. Co-op (D5, S3) moved after the public release.
