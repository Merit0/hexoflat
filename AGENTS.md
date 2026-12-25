# hexoflat (Path of Will)

Original cooperative tactical fantasy game: turn-based combat on a hex map, campaign, math-driven Will.
Never copy names, texts, art, terms or balance of other games (Frosthaven included); `docs/design/` is inspiration only.
pnpm + Turborepo: `packages/engine` (rules, pure TS), `apps/web` (Vue 3, Pinia, PixiJS), `apps/api` (NestJS, Drizzle, Postgres), `apps/playwright`.
The server owns hero and world; the web sends commands and draws a projection. Single-player now, drop-in co-op later.
Owner: Oleh. Reply in Ukrainian. References to Claude in project docs mean any coding agent.

**Dungeon work: read `docs/architecture/DUNGEON-GENERATOR-PLAN.md` §7 first.** Journal: `docs/architecture/DUNGEON-GENERATOR-JOURNAL.md`.

## Invariants

- Work on the branch Oleh checked out. No new branches, no `git commit`. Read-only git: `git --no-optional-locks ...`. This beats any skill text.
- Game rules only in `packages/engine` (no Vue, browser, NestJS, DB). The server computes; web sends commands and draws.
- State changes only through Zod-validated commands that emit domain events. Randomness only through the seeded RNG.
- Hidden server data (seed, secret, answers) never reaches the client.
- No `CONTENT_VERSION` bump without Oleh. Content is data, validated, apart from runtime state.
- No old save formats: saves are reset; never add legacy readers, upcasters or conversions; an unknown format is a clear error (Oleh 2026-12-07; existing ones go in L0).
- UI text only through i18n (`uk`, `en`). Selectors only in Components (`src/components/*.component.ts`); specs call Features only, no `page`, locators or `waitForTimeout`.
- Every mechanic has a `tableRule`: one sentence for the physical table.
- Changing behaviour starts with characterization tests. Never raise lint or coverage thresholds.
- No code comments. Every button/input/select/textarea has a `data-testid`.

## Commands

- `pnpm lint`, `pnpm typecheck`, `pnpm test` from the root. One engine test: `cd packages/engine && pnpm exec vitest run <path>`.
- Web Vitest reads engine `src` (test alias); web build, typecheck, API and e2e read `packages/engine/dist`, which `pre-push-e2e.sh` and the Playwright webServer rebuild. Other runs: `pnpm build` after engine edits.
- Full regression: `pnpm test:all` (every level, no Turbo cache, needs Postgres; reports in `logs/test-all/`). One e2e spec: `sh scripts/pre-push-e2e.sh <spec>`. The worker count (2) is only in `playwright.config.ts`. Never stop the dev stack.

## Tests

- A contract test title has its id (`REQ-DELVE-007`); a pipeline piece or effect test has `STAGE:id` or the effect id.
- API tests use real Postgres (`hexoflat_test`). Only named e2e specs; rerun only the failed ones.
- Agents run e2e (`pnpm test:all`, `sh .husky/pre-push`, `scripts/pre-push-e2e.sh`, `playwright test`) only when the task names the runs, and only those runs. Otherwise the report names the specs worth running.
- Tests run only locally: pre-push (the approved list) and the full regression by hand (`pnpm test:all`). CI runs no e2e.
- `scripts/pre-push-list.json` is the only pre-push list. A group has `name` (its Playwright tag without `@`), `engine`, `api` and `web` paths, and `e2e.hook` and `e2e.full` ids; `full` ids run only in the full regression.
- Pre-push fails when a listed file is missing or runs no passed test, a listed id is not found exactly once, a hook e2e did not pass (skipped included), or an active e2e of a connected group is not in exactly one e2e list, or an e2e does not have exactly one group tag, the name of its folder.
- A content group joins the list as one new entry, only in the phase that reconnects the content. That phase removes its `@needs-tokens:<kind>` skips and is complete when its tests pass in pre-push.
- Each B/H phase must un-skip its own group and make it pass on the target model. A returned test that pins behaviour contradicting T4C-TARGET is rewritten to the target or deleted with the reason; code is never bent to an old test. A phase is done only when its group of untagged skips is 0.

## Tokens

1. A finished phase = one line here. Read only the 2 newest journal rows.
2. Web phases are two chats: engine + API, then web + e2e.
3. Load only skills the prompt names. Read plan sections by number, code by grep and line ranges.
4. Report = table done / tests / questions + journal row.

## Skills

"Load skills: X" means: read `.agents/skills/X/SKILL.md` (symlink to `.claude/skills`).
`hexoflat-engine` engine; `hexoflat-web-state` stores, composables, services; `hexoflat-render` PixiJS; `hexoflat-e2e` Playwright; `hexoflat-phase` only if named. Then read only the `references/<topic>.md` you need (table in SKILL.md).
After a feature update the skill files it changed (details go to `references/`, SKILL.md <= 25 KB) and this file.

## Journal

Row: `| date | phase | result <= 2 sentences | deviations | debts |`, newest first, <= 400 characters. Questions to Oleh in one list at the end; decide technical details yourself and journal them.

## Stop and report when

- The prompt conflicts with code or plan.
- `CONTENT_VERSION` or a rule outside the phase must change.
- A test finds a real bug outside the phase: give seed and `file:line`.

## Run before reporting

No project hooks exist (`.claude/settings*.json` has none). Run by hand:

1. `git --no-optional-locks status -sb` and `git --no-optional-locks rev-list --left-right --count HEAD...origin/main` (user SessionStart hook: branch divergence).
2. Before reporting any code change, run `pnpm exec eslint --fix` on all added or modified TypeScript and Vue files in the task, including staged files. Use `git --no-optional-locks diff HEAD --name-only --diff-filter=AM -z -- '*.ts' '*.vue'` to include staged and unstaged tracked changes, and include new untracked task files explicitly. Inspect the fixes, then rerun ESLint on the same files without `--fix`. Fix remaining errors within scope before reporting. If a scope constraint prevents fixing an error, report its file, line and rule. Do not stage the fixes.
3. `pnpm lint`, `pnpm typecheck`, `pnpm test`.
4. `pnpm format:check` (husky pre-commit: eslint + prettier).
5. Commit title for Oleh: conventional (husky commit-msg). Pre-push runs the approved list.

## Standing rules

**Area rules: docs/STANDING-RULES.md - read the section of the area you touch.** More: the skills and `docs/PROJECT-STATUS.md`; battle: `docs/battle-system/BATTLE-HANDOFF.md` first.

Product

- Never change Oleh's UI design unasked. Messages only through `bannerMessageStore.showMessage` (banner).
- Shared logic is written once and reused on every map; state and components are shared across desktop, tablet, mobile. Board kinds: `switch` with `assertNever`.
- Hexobjects act only through the tool hex (e2e: `tool-action-button`), one top-priority action; never by click. No SNEAK. Hands are equal.
- Quest board opens only from its hex; it shows Seeker cards, but the Seeker run is deleted since H-1 (last at `167b9bfa`). Hover card of gear: name, description, token type only. Coins have no rarity.
- Battle is off until the squads group returns (B-1). Half a heart is alive; health bonuses never heal.
- Demonic and Angelic skill nodes stay priced above capacity. Seeker UI never reveals the hidden trail.

Will and delves

- Zero Will is never a defeat. Will changes only via `grantWill`/`spendWill`; costs come from content, never from a payload. Capacity <= 500; day = 500 spent Will.
- Only `ENTER_DELVE` and `DESCEND_DELVE` → `createDelveWorld` build a level; `LEAVE_DELVE` and `ASCEND_DELVE` are free; death closes for `cooldownDays`; entry never asks about low Will. The hover card will show `recommendedCapacity` when the delve token group returns. A drawn entrance needs `overrides.delveProfileId`.
- A delve has no entry puzzle: `secret-path` is deleted since H-1 (last at `167b9bfa`) and returns with the delves group.
- Gate arrival: free hex beside the destination's entry object, not the last position; a built delve level keeps its remembered hex.

Server and web

- Command envelope `{ commandId, heroId, aggregate, expectedRevision, command }`, idempotent, revision-checked, journaled in one transaction.
- Login shell knows no game: `user-store` is auth only, game code navigates via `appRouter()`, content is validated in the API, never in the browser.
- `updateBoardSnapshot` reduces server replies and `swapActiveMap` installs the active snapshot. A late answer drops the render, never the server's effect. Tickers only via `subscribeTicker`.
- New verbs/headers go to `apps/api/src/cors.ts`. `DEV_*` needs `e2eFixturesEnabled()`. Expedition documents: 3 MB each.
- Tools: `pnpm --filter @hexoflat/api seed-hero|hero-history|hero-rollback`. Data SQL (`0009`, `0012`, `0013`) is run by hand on the dev DB (it keeps no drizzle journal). A new document shape gets a new format name.
- Stack decisions: Drizzle, custom JWT, Playwright, REST + WebSocket; no Prisma, Keycloak, Cypress. No new import cycles (`KNOWN_CYCLE_FILES` is frozen).
- E2E groups and tags: `apps/playwright/README.md`.

Tokens and economy

- Vocabulary: `dimension` = world, `tokenType` = Spark/Idol/Gloom/Alien, `tier` = base/unique, `light` = glow.
- No read-time key translation, no token id with a seed; ids via `tokenSourceIdOf`; gear needs `TokenSupply`. Prices divisible by 20, read from the token; `loot-economy.test.ts` stays in band.
- Attributes: only weapons, shields, armor, boots, gloves, helmets; no generator growth; no second Wisdom (A06); A07 deferred, Focus last (A16); AG7 on request.
- LG5d, LG5e steps 4–5 wait for Oleh. Battle balance tests stay skipped until shields are reworked.

Roadmap

- Migration phases 11–12 paused; co-op after release (`docs/release/FIRST-RELEASE-CHECKLIST.md`).
- Read first. Exploration: `docs/EXPLORATION-SLICE-WORKFLOW.md` §3. Maps: `docs/WORLD-MAP-BOARDS-PLAN.md` Part 2. Quests: `docs/quest-board/Q0-AUDIT.md` §11, §13. Persistence: `docs/player-persistence-plan.md`, last sections.

## Finished phases (doc, then one line per phase)

`docs/architecture/DUNGEON-GENERATOR-JOURNAL.md`

- TOKEN-FIX: `...PORTAL_KINDS` in `ENABLED_TOKEN_KINDS` (`world/enabled-token-kinds.ts`) is the one line that switches all portals. The layout rule and the hero start cell rule live once, in `withTokensLaidOut` (`world/token-layout.ts`), and tests call it too (REQ-GATE-034, 038).
- PORTAL-3: `packages/engine/src/token-interaction/` holds the whole path from two tokens to the result: `analyse-interaction.ts` (two token types → common actions), `interaction-options.ts` (options for the snapshot), `interact.ts` (checks `WORLD_INTERACT` and picks the action), `enter-portal.ts` (the only portal logic). `world/change-board.ts` is the shared end of every board change; `travel.ts` knows only the board edge and dungeon gates. ESLint lets the analyser import only `enums/hex-action-type.ts` and closes `token-interaction/` to `content/` and `boards/`; a new portal type is content data plus one entry in `PORTAL_KINDS` (REQ-GATE-033).
- PORTAL-2: `WORLD_INTERACT { toolId, targetId, action }` takes the hero through the two portals to a free cell beside the portal back; `WORLD_TRAVEL` gates serve only dungeon gates, and `WORLD_ACTION` has no `ENTER`. Each token of a snapshot carries its `options`. The web does not send the command yet (REQ-GATE-010..012, 015, 020..027, 032).
- PORTAL-1: `homeland-gate` and `camping-entrance` stand as tokens and block their cells. `world/token-layout.ts` lists the tokens of a drawing for any kind, `withTokensLaidOut` there gives the list to the Croupier each time the API opens a board, and drawn tokens are never saved. A door revealed by a step shows after a reload (REQ-GATE-004, 032, 034, 038).
- TOOL-12: the ring closes when the slot its token came from no longer holds that token, a swap included. The one rule is in `use-map-tool-ring.ts`; `tool-ring/` knows no slots (REQ-TOOL-67).
- TOOL-11: the ring takes the token that lies in a hand slot. `composables/use-hand-slots.ts` alone says what lies there (the equipped item, else the hand from `tools`); Inventory, the ring and the picture of the hex read it (REQ-TOOL-64..67).
- TOOL-10: `ENABLED_TOOL_KINDS` is deleted; an actor always has its two hands, and only the Settings toggle switches the ring.
- TOOL-9: the ring keeps only the id and the cell of the tool that is out; its picture is read by that id from the two hand slots, and a tool that leaves them does not come back by itself (REQ-TOOL-60..62).
- TOOL-8: the ring is web state like the mouse pointer: no request, nothing saved. The server gives only `tools`; a hand is never on a board, a token has no level, and saves are `placement-v1` again (`placement-v2` is refused). The server ring last exists at `e0a50d4b` (REQ-TOOL-57..59).
- TOOL-7: a dev toggle in Settings (`toolRingEnabled`) switches the ring, not the hands. Only `use-map-tool-ring.ts` reads it; a tool on the map goes at once (REQ-TOOL-51..53, 55).
- TOOL-5: the Croupier accepts a token by its own kind (`ENABLED_TOKEN_KINDS`), never by its group; a taken tool closes an open step question (REQ-TOOL-42, 44, 45).
- TOOL-3b: the wheel over the board or USE on a hand in Inventory puts the hand on the map; the pointer moves it, Esc or "-" puts it back. `apps/web/src/tool-ring/` holds the state, `use-map-tool-ring` connects it to the map screen (REQ-TOOL-31, 33..38).
- TOOL-2c: the hero always has two hands, one per hand slot (`<actorTokenId>:hand:<slot>`, `HAND_SLOTS`), and `tools` lists them as `{ id, kind, slot }`. A hand is not an inventory item; its data comes from the snapshot (REQ-TOOL-01, 29, 30).
- TOOL-2b: the web keeps no hand state. `hero-tool-store`, `use-stop-tool-when-unequipped` and the `stopTool` and `clearResolvedActions` effects last exist at `0aa2edd8`; `WorldEffect` is only `log`. The hand is back since TOOL-3b (REQ-TOOL-06, 07, 24).
- TOOL-2a: banner messages live in `stores/banner-message-store.ts`, which knows no tool. The store owns the 3 seconds of a message, a new message starts them again, and `action-alert-banner` only shows it (REQ-BANNER-01..04).
- TOOL-3a: `tokenEvents` use the snapshot visibility, and a refused hero move leaves the hero in place (REQ-TOOL-20). Its server ring is deleted by TOOL-8.
- TOOL-1: the engine computes the hero's tool list (`tools/hero-tools.ts`, today only the hand) and every world snapshot carries it as required `tools`. `tools/` imports only itself and `zod` (REQ-TOOL-01..05).
- E2E-7: `pnpm test:all` runs every level and prints one table; e2e left CI, and the impact map, the slow split and `@smoke` are gone. The hook checks that a spec has one group tag, the name of its folder.
- BF-5: the board constructor copies its input once, checks the copies (`mapId` too, `BOARD_MAP_ID_INVALID`), sorts cells by row then column and freezes them, so the input order never matters. The pre-push list runs the whole `src/boards/` folder (REQ-BOARD-CTOR-01..05, REQ-BOARD-DEP-04).
- TEST-1: ESLint rejects a skipped test (`skip`, `todo`, `fixme`) in engine, API and web unit tests and in e2e specs without `@needs-tokens:<squads|portal|drawn|tool|quest>` in its own title. `quest` is the quest entrance token.
- BF-4c: `srv-index` names the owner map of a stored board. `readStoredWorldHeader` rejects a document whose `locationKey` differs from it (an id outside the index is not checked), and `readBoardWorld` rejects a generated document of a static map (REQ-BOARD-MAP-05..09).
- BF-4b: a board has exactly `id`, `mapId` and `cells`. `ServerWorld` owns `background` (saved in `board-cells-v6`), and the opener passes `fogPolicy` to `buildServerWorld`. The board core has no import exceptions (REQ-BOARD-SHAPE-01..02, REQ-BOARD-BG-01, REQ-BOARD-FOG-01..02, REQ-BOARD-FMT-01).
- BF-4a: `runBoardPipeline` is the only builder of a new board, and `mapId` (the owner map) is a required input that the opener passes: a static board its own key, delve levels `DELVE_LOCATION`. Tests build a drawing with `drawnBoard` (`board-setup/drawn-board-test-setup.ts`) (REQ-BOARD-MAP-01..04, REQ-BOARD-BUILD-01).
- BF-3c: the board core knows only the cell type ids (`CELL_TYPE_IDS`, `CellTypeId`, `DEFAULT_CELL_TYPE` in `boards/cell-type.ts`). Passability, visibility, drawing symbols and `tableRule` are in `boards/terrain.ts`, outside the core (REQ-BOARD-CELL-01..02).
- BF-3b: `boards/board-queries.ts` answers only structure (`cellAt`, `neighbourCells`) and is a core file. Who may stand or step is in `world/cell-entry.ts`; `world/walled-in-gates.ts` runs from `validateBoardContent`, not from a board builder (REQ-BOARD-NBR-01..03, REQ-BOARD-WALL-01..02).
- BF-3a-2: the board core is the exact list `BOARD_CORE` in `eslint.config.js`; it imports only itself and `zod`. Exit sides are read from a drawing in `board-creator/drawn-exits.ts` (REQ-BOARD-DEP-01..04).
- BF-3a-1: `board-seams.ts` is seam geometry on the one 18x17 grid. Hero landing behind a connector is in `world/hero-placement.ts`, `lintSeam` in `board-setup/board-linter.ts` (REQ-BOARD-LAND-01..03).
- BF-2b: a connector stands only on the grid edge of its side (`CONNECTOR_NOT_ON_GRID_EDGE`), the same edge `mirrorAcrossSeam` uses. A drawing outside `recipe.frame` fails with `DRAWING_OUTSIDE_FRAME` (REQ-BOARD-STR-04..07, 10..12).
- BF-2a: `assertBoardCells` in the board constructor is the one structure check: cells on the 18x17 grid with integer coordinates, no duplicates (its connector rule is replaced by BF-2b). `assembleHexMapModel` takes `cells` and drops nothing (REQ-BOARD-STR-01..09).
- BF-1: a board owns its cells. The constructor copies the declared fields and freezes the board, cells array, cells and coordinates, so tests draw cells before construction with `testBoard({ drawn })` (REQ-BOARD-OWN-01..10).
- H-2: board snapshots carry `tokens` (`ClientTokenView { id, kind, coordinates }`, plus `options` since PORTAL-2) of revealed cells, and one `token-layer` draws them by kind, the hero included. The web keeps no hero position (`heroCell` reads the snapshot), only walk steps animate it, and session start enters the camp for a hero without presence. The tool ring, loot flight, hex card and `hand-tools` last exist at `04f48d0b`.
- H-1: the hero is a token of kind `hero`, placed and moved only by `Croupier`; its cell is read with `heroCellOf`. `BoardExplorer` holds the explored cells per board and game (`srv-exploration`), and `reveal(cells, reason)` is the only way to explore. ESLint lets only the Croupier module import `placement.ts`. Formats: `board-cells-v5` (v6 since BF-4b), `static-board-cells-v4`, progress v20. The Seeker run, entry puzzle, `SPEND_WILL`, `return-portal` and `clear-fog` last exist at `167b9bfa`.
- B-4 portals: Return Scroll portals and the dev delve reset are deleted (last at `9ee192ec`); they return through the croupier. `WorldFinders` is in `world/world-finders.ts`.
- B-4: only the board stores its own id (`BoardId`, read as `world.map.id`), `coordinateKey` is the one cell key, and `board-structure.ts` checks a board when it is built or loaded (`BoardInvalidError`). Entrance ids are `silesia.10:3`, progress v19.
- B-3: a cell is `coordinates`, `cellType` and an optional `mapConnector`; the background belongs to the board. `STONE_WALL`, regions, movement blocks and path numbers are gone from cells; generator regions stay in `BoardPlan`, secret-path choices in `entryPuzzle.choices`. Formats: `board-cells-v4`, `srv-quest` version 5.
- B-2: the board (`boards/`, `map/models/`), its cell building (`board-creator/`) and `board-setup/` import no tokens, Placement, croupier or content; ESLint `import-x/no-restricted-paths` closes all three. Builders take a blueprint or recipe and return the board only, `openBoard` registers it, and `Placement` holds token positions only. Token setup, timed actions with tool wear and the delve simulator last exist at `63ddafa2`; debts are in the journal.
- B-1: the board is an immutable place without tokens. `Placement` holds ordered stacks, only `Croupier` writes them and mints ids, and the API saves them in `srv-placement` and `srv-croupier`. Chest opening, regrowth and portal flee are off, and all battle code (web + engine) is deleted (last at `f1593dbf`); debts are in the journal.
- TEST-TAGS: pre-push runs repo-wide lint and typecheck, then the pre-push list. The list passes with tagged token-dependent skips until BOARD-AUDIT.
- WB-1i: world rendering reads server snapshot cells by boardId. The client map model, TileDiff and dirty-tile tracking are gone.
- WB-1h: the dev board bridge loads behind DEV, recipe preview draws draft cells, and live diagnostics read the matching board snapshot.
- WB-1g close-out: Return Scroll ignores duplicate USE while pending, reports portal refusals, and removes unused portal FX. REQ-JR-09 is green.
- WB-1g: Return Scroll sends world portal commands from the board snapshot. Local portal preview, entry and tool locks are gone, and quest hand input stays active.
- WB-1f close-out: removed WorldLoop and deleted-API tests, restored Playwright typecheck with token dependency tags, unified battle hero membership, and closed REQ-JR-09.
- WB-1f: removed world token actions, loot replay and cell-timer ticks. Knowledge and battle restore use the board snapshot. WB-1g, WB-1h, WB-1i and TEST-TAGS debts are in the journal.
- WB-1c close-out: removed unused world token actions, including the camp chest claim wrapper. Quest hover keeps its localized token cards, and delve closure text and locale validation share one key builder.
- WB-1c: world token actions and tooltips removed until their token groups return. Quest and battle tooltips remain available.
- MOVE-c2: world hover follows server `reach.via`, shows the projected Will cost and clears during movement and battle.
- MOVE-c2 close-out (REQ-MOVE-45..50): loaded replies require a validated reach tree, player reach uses a session listener, and battle start clears the preview through empty reach.
- MOVE-c2 close-out 2 (REQ-MOVE-45..46): mirrored inventory recovers revisions before publishing reach, and loaded replies validate their tree against the returned hero position.
- MOVE-c1 defect fix 2 (REQ-MOVE-51..53): loaded world replies require `reach`, early refusals skip board loading, and applied replays return current hero and reach or typed `NO_WORLD` (MOVE-a3).
- MOVE-c1 close-out: `KNOWLEDGE(step)` executes the shared world step, replays show current reach, and equipment commands query the existing expedition.
- MOVE-c1: snapshots and movement or equipment replies project the shared shortest-path tree with explored `at`, `via`, `steps` and Smart Step cost. `KNOWLEDGE(step)` uses the shared fog reveal rule.
- MOVE-a4: a refused step names the attempted route cell in `walk.at`; a first-step rejection also returns it in the response's `at` and preserves it on replay.
- MOVE-a3: moving to the occupied connector crosses without a step, and replay of a crossing returns the hero’s current board.
- MOVE-b1: the web sends one `WORLD_MOVE_TO` per explored target and applies the same server walk projection to movement and correct effort answers.
- MOVE-a2: correct effort answers use the shared walker and return the walk receipt and destination snapshot when they cross a seam.
- MOVE-a: `WORLD_MOVE_TO` plans an explored route on the server, reports per-step fog and crosses board seams in the same command.
- SEED-1: client board snapshots omit the world and recipe seeds. Loading a board in the web app initializes no world RNG.
- WB-0b: world command responses carry `revealed` cells in the shared snapshot format. Full destination snapshots cover travel.
- WB-0a: server board snapshots expose `boardId` and Zod-validated `cells`; server fixtures load stored board documents.
- G3b (GG13): legacy boss-level migration removed (0 saved boss levels below version 3)
- G3 (GG4, GG2): delve token ids `mapId:col:row` / `mapId:tN` (serial in `nextTokenSerial`, old saves upcast at load); a foreign-dimension placement rejects the attempt (`FOREIGN_DIMENSION`)
- G2b (Part C): content `fog: 'SIGHT' | 'NONE'` on recipe and drawing (progress upcaster 15 → 16); an old delve world without descriptor is fogged
- G2 (GG3): delve boards fogged like static boards; battle squads under fog never reach the client (T4a)
- Board seams: touching boards share one edge line, crossing keeps the hex (REQ-BOARD-013)
- Redrawn static boards: a stored map with an old `drawingHash` is rebuilt on load (REQ-BOARD-012)
- Five Silesia boards: west, east, south added; south cave on its own board, retreat budget crosses one board
- secret-path: first-level puzzle from the profile and in-place descent reveal, with entry quest removed
- Dev settings author map-wide and individual delve entrance access
- Unified watchers and dev settings reset of all delves
- A6b (delve audit): isolated recipe preview, server diagnostics tab, Chromium and production-bundle checks
- A6a (delve audit): persisted generation diagnostics by map ID and versioned stable piece streams
- A5 (delve audit): Will ranges calibrated on separate batches and checked against observed outliers
- A4 (delve audit): exact nominal Will on shortest routes, including guarded chest detours
- A3 (delve audit): profile-defined recipes and squads, explicit simulator entrance context
- A2 (delve audit): pinned generation for open delves and legacy save compatibility
- A1 (delve audit): shared recipe validation and checks for each delve level role
- A0 (delve audit): reload test prefers an unwatched step and settles any ambush before reload
- D9b: Delves tab in the dev board panel, simulator worker and production exclusion (removed in B-2)
- D9a: deterministic delve statistics and calibrated Will thresholds, REQ-DELVE-018 active (removed in B-2)
- D8: boss victory reveals the exit portal and closes the delve on departure
- D7: guarded cave chest and a consumable key for its descent
- D6b-2: entry quest return and Chromium coverage. WB-1i removed the descent reveal animation until the delve-entrance token group restores it from the server response’s revealed cells.
- D6b-1: entry Seeker quest returns to the held level and reveals descent
- D6a: internal board effects and hidden entry descent
- D5b: visible squad zones tinted on the delve board
- D5a: delve squad vision zones and shared ambush battles
- D4: Return Scroll portal pairing and confirmed battle flee
- D3b: delve levels in the browser and Playwright
- D3a: delve levels in engine and API
- D2c-2: effort step panel on the map
- D2c-1: effort step in engine and API
- D2b: delves end to end per entrance
- D2a: `DelveRecord`; day = 500 Will
- D1: delve profiles, linter, entrance tier
- D0: board generator hardened, REQ-BOARD tests

`docs/architecture/TRANSITIONS-PLAN.md` (journal: its §3)

- LOGIN-SHELL: before sign-in the web loads no game code or content; `game-entry.vue` enters the game, content validation runs at API start and in engine tests, recipe checks read recipe cells.
- BOARD-EMPTY (engine + API): a board knows no token, the `TokenRegistry` holds each token's place; every board is assembled empty, documents and diffs carry cells only (SQL `0012_boards_without_tokens.sql`), the hero is `heroCoordinates`; token tests are `skip`, web + e2e follow.
- T9-1 (K7a): world actions use the server’s equipped item token, and tool wear is persisted with TOOL_WORN even when the action breaks the tool and is refused (REQ-TOOL-WEAR-01–08). Off since B-2 until the resource group returns.
- T8-4c (K5): the player, quest and world services replay only their own journal record; another `aggregateKind` or command type is `FORBIDDEN` (REQ-SAVE-28).
- T8-4b (K5): opaque squad battle IDs and fog-filtered client events, including journal replay. The field layout stays the same and battle RNG uses the new ID.
- T8-4a (K5): client snapshots and command replies use a client engagement without squad IDs. Web hydrates it separately from the stored server engagement (REQ-GEN-FOG-11).
- T8-3 (K2, K6): battle restore carries the same hero token through croupier remove and place events. Battle RNG combines the private world seed and the field seed with SHA-256.
- T8-2 (K4b): item tooltip attribute rows come from token attributes; baked description keys and the old source kind are gone
- T8-1 (K4a): battle items carry no `shieldCapacity`; shield sides come only from content (equipment `block.sides`, `BATTLE_ITEMS` block), an unknown item has 0
- T6b (1–4): REQ-LOOT-092 fixed, enemy token types by kind, `srv-quest` version 2; grave entry-hex loot kept with its tableRule (`loot-plan.md` §1.1); e2e fixture `solve-entry-puzzle` saves presence (REQ-HERO-09); a boxed-in hero on a grave can always close the battle (REQ-LOOT-089). Known deviation: VISIT owner from the `seeker:` id prefix, revisit after T7.
- T6b-2: enemy kinds have their own token types with remains sprites; Seeker always plays on its board (`srv-quest` version 2, no run ground or chest container); descent sprite from content; `testItemToken` in test setup; migration 0011 test on its own rows. `useVacatedEntry` kept, its rule wording is open (D).
- T7c: Seeker's ACTOR token and progress presence share the VISIT board and hex. Reload restores the actor, pause and exit keep the captured camp hex (REQ-JR-12).
- T7b: static deltas keep drawing-scoped token ids and reject foreign prefixes in drawn-token references with `SAVE_FORMAT_UNSUPPORTED`.
- T7a: battle movement and projected paths share the token standing rule on TOP and COVERED (REQ-BT-19).
- T6: camp fog in the drawing, descent placeholder, content-driven placement, test-only `createServerWorld` and a pinned REQ-GEN-ID-03 seed (20/20); `start-battle` still serves guarded chests.
- L0b (L0 closed): HTTP 409 and WS `hero:error` with `SAVE_FORMAT_UNSUPPORTED` show the hero reset instruction in the existing world-load alert (uk/en, REQ-SAVE-26).
- L0a.3: shared save schemas and client world hydration read current shapes, progress v17 (v20 since H-1) requires pinned delve plans for pipelines 1–3, and journal retries return stored events without conversions (REQ-SAVE-15..25)
- L0a.2: inventory v6 and progress v17 (v20 since H-1) require exact versions, rollback requires a versioned current snapshot, and authenticated reset replaces unsupported aggregate rows in one transaction (REQ-SAVE-08..14)
- L0a.1: world, battle, Seeker and index document readers distinguish unsupported shapes from damaged saves in HTTP and WebSocket (REQ-SAVE-01..07)
- T5: Seeker opens through `openBoard` as an 18×17 VISIT with a unique id and shared registry (REQ-ID-05). The visit document holds door, chest and loot tokens. The hero uses ACTOR and the 32×24 recipe and fieldless Seeker reader are gone.
- T4c-11b: web reads through the session registry, cache probes stay JSON, and visible token events redraw cells. The hero remains on TOP until Leave battle or login settlement carries the same token to camp (REQ-TOK-01, REQ-HERO-08).
- T4c-11a: world command replies can include fog-filtered `tokenEvents` for UI reactions (REQ-CMD-04/06). `tileDiffs` updates the board and registry. Web migration and Playwright follow in T4c-11b.
- T4c-10c: the croupier settles source-board squads via `removeToken` or `changeTokenState` (REQ-BT-17), the hero returns to the start hex on victory, participant damage lives in `participants.ts`, and the embedded battle readers are gone.
- T4c-10b′: battle commands run on registered tokens, with `boardId` in `BattleState` and the same hero token carried by the croupier. The API persists `battle:<battleId>` separately and rejects embedded battles (REQ-BT-07/11/15). Remains stay on TOP and block steps, inspection uses the chest mechanism, potions are spent on use, and the web receives the existing projection.
- T4c-10a′: tests build a battle only through `battle/battle-entry-test-setup.ts` (`testBattleStart` over `startBattle`, `battleWith`, `reloadedBattle`; web `local-battle.ts` starts through it) and read or set participants only through `participants.ts` or the projection; ESLint `hexoflat-battle/no-battle-storage-access` on test files (REQ-BT-18)
- T4c-9 (chain 2/3): one actor command `{ actor, action }` (`src/actors/actor-command.ts`): battle `actInBattle` (turn by `battle-turn-system.ts` `grantTurn` before validation; AI only after the croupier `NEXT`, which `run-enemy-turn` maps to), world `actInWorld` (`BATTLE_OPEN`, `NOT_YOUR_TURN`); validate then apply, no clone rollback (REQ-SYS-01/02); `positionOf(store, p)`, `setShields`/`shieldsOf`; turn files in REQ-BT-16
- T4c-8b (chain 1/3): placement, movement, strike, push/saw, heal, items, catalogue, sim and `battle-board.ts` read and write participants and field tokens only through `battle/participants.ts` (storage still `BattleState`, REQ-BT-16 AST scan); `stampDrawnTokenIds` → `assertDrawnTokenIds` (REQ-ID-04)
- T4c-7c-2: outside battle nothing seats the hero: `seatHero` only in `battleHeroOf` (`world/battle-seat.ts`, `// T4c-8: remove seating`), `heroCellOf` has no fallback, `heroCoordinates` read only via `returnHexOf` or as an arrival fallback (REQ-HERO-06 AST scan); `createServerWorld` opens with presence; tests: `teleportHero` places if absent, `createServerWorldWithoutHero`, `withTestHeroBack`
- T4c-7c-1: every API load passes `presence` to `openBoard` (hero placed by the croupier at the presence cell; a redrawn or new board uses its own cell); `WORLD_ENTER`, relocate and the delve fixture stand the hero via `standHeroOn`; `standIn`, answer `hero` and `campPlace` read the token (`api/world/hero-place.ts`); API fixtures use `storeHeroOn`; REQ-HERO-04/07 on Postgres
- T4c-7b: the hero token stands on the presence board's `ACTOR` layer: the croupier seats it on open (`OpenBoardContext.presence`; a reopened or redrawn `mapId` carries the same object) and at a command boundary (`seatHero`, until 7c); a step is `moveToken(PLAYER)` in `arriveAt`; travel, portal, respawn, reset, refresh and a lost level use `carryHero` (REMOVED + PLACED, same instance); `presenceOn`, `heroJourneyOf` and saved/projected `heroCoordinates` read the token (`world/hero-presence.ts`); tests teleport with `teleportHero` (REQ-HERO-01/03/05)
- T4c-7a: third cell layer `ACTOR` (excluded from document, diff, projection, tile diffs); content token `hero` (NONE); content `actorStands` (loot `false`) read by `canActorStand` with one `standOverride` hook, used by `canEnter`; `placeHero`/`transferHero`/`removeHero` (`world/hero-token.ts`) croupier only (REQ-STAND-01, REQ-HERO-02/04a); production does not place the hero yet (T4c-7b)
- T4c-6b: engine and API tests read tokens only via `tokenOn` / `coveredOrTopTokenOn`, presence via `tile.tokenId`; `hexoflat/no-tile-token-read` covers engine and API tests (exempt only L0 `quest-map-state.ts`; web until T4c-11)
- T4c-6a: engine production and API test-support read tokens only via `tokenOn(map, tile, layer)` / `coveredOrTopTokenOn` (registry of `map.tokens`, `TOKEN_MISSING` on an unknown id, REQ-TOK-02), presence via `tile.tokenId`/`coveredTokenId`; type-aware ESLint `hexoflat/no-tile-token-read` (tests and web until 6b/T4c-11)
- T4c-5d: `game` required everywhere (no default), `new GameBoards(` only in owner modules (REQ-REG-08, ESLint); `tile.hexobject`/`hiddenObject` setters removed, tests write through `putTestToken` (croupier) and take `testGame()` (REQ-CMD-03)
- T4c-5c: portals, quest entrances, `placeMapObject`, SCOUT, `tile-diff` restore and `joinStore` go through the token layer; a delve level is assembled with final `<mapId>:…` ids, no rename on a fresh level (REQ-CMD-07, REQ-ID-03); slow engine files in the Vitest project `engine-slow`
- T4c-5b: token command layer `world/token-commands.ts` (`placeToken`, `moveToken`, `removeToken`, `changeTokenState` with an actor); one `TOKEN_*` event per change into `GameBoards.tokenEvents`, never in an answer; only the croupier places and removes (`TOKEN_ACTOR_REFUSED`); layout, loot, chest containers, regrowth, finishers and effects go through it; a restored document emits nothing (REQ-CMD-01/02/05/06)
- T4c-5a-2a: `applyTileDiffs(map, diffs, game)` keeps token objects in the live game (two passes, same id = same object, REQ-REG-09); battle, Seeker, tools and editors build into their own `new GameBoards()`, web uses each served world's game (`servedGameOf`); production calls name their game (REQ-REG-10 scan)
- T4c-5a-1: only `GameBoards` makes a `TokenRegistry`; every board is built with a game's registry (`game` option, bridge `new GameBoards()` until 5a-2), API builds into `gameBoardsOf(tx)`; an unloaded board keeps ids, reads throw `BOARD_NOT_LOADED` (REQ-REG-04/05/07)
- T4c-4: one `TokenRegistry` per game state (`GameBoards` load/unload; API `gameBoardsOf(tx)` per transaction), `BoardTokenStore` holds only ids; covered tokens `<boardId>:c:r:covered` (REQ-REG-01..03)
- T4c-3: every token id is board-scoped: pipeline `runBoardPipeline({ boardId })` emits `<boardId>:c:r`, play `<boardId>:tN`, battle board `battle:<battleId>`, `HexObjectFactory.create(id, key, overrides?)` without a default; portal pair by token ids (REQ-ID-01/02)
- T4c-2: one `BoardTokenStore` per board (layers TOP/COVERED), a cell holds only token ids (`tile.hexobject` is a facade until T4c-4); saved boards are `board-field` / `static-board-field` in `BoardField` shape, any other format is `SAVE_FORMAT_UNSUPPORTED`; `toJSON` returns copies (REQ-TS-01..03)
- T4c-1: tokens and actors measured (a)–(f), split T4c-2..11 proposed in §2, characterization REQ-ACT-01..04 in `world/actor-tokens.characterization.test.ts` (hero step, squad → battle → settle, reload mid-battle, tokens after save/load)
- T4b-2 (GG7 done): the battlefield is a `BoardField` (cells + token placements) opened by `openBoard({ kind: 'BATTLE' })`, owner BATTLE, recipe on the 18x17 frame; walls, boulders and saws are tokens read by content capabilities `battle: { blocks, pushable, hazard }`; old `board`/`boulders` read once by `readLegacyBattle` (REQ-BT-09..12); visible area is recipe `visibleArea`, push weight is content `pushable: { weight }` (REQ-BT-13/14)
- T4b-1 (GG7, part 1): battle on board frame coordinates `{ columnIndex, rowIndex }` of the 18x17 frame (`BATTLE_CENTRE` 9:8, keys `c:r`); old `{ q, r }` battles read once in `battleStateSchema`; ties, AI hash and grave ids keep `battleStableKey` (REQ-BT-05..08)
- T4a (GG11): the server stores the battle placement (`BattleState.placement`: biome, direction, ambush) at start and sends only its biome in the battle view; the web computes no placement and the engagement carries no squads (REQ-BT-01..04)
- T3d (T3 done): `journeyOf` top always equals presence (board, mapId, cell; camp too); REQ-JR-02/03 on Postgres in `journey.integration.spec.ts`; flee e2e REQ-JR-11 `slow/board/delve-flee.spec.ts`, its seed `delve-guarded-key-8` guarded in `delve-seed-fixture.test.ts`
- T3c: return targets from `journeyOf(progress)` (home → entrance → levels → current board; derived, not stored); visit boards deleted only by `closedVisitBoards` (owner VISIT)
- T3b: every world board through `openBoard(source, ctx)` (STATIC / RECIPE / STORED), `owner` WORLD | VISIT saved with the document; no (0,0) fallback (`NoArrivalError`, `NO_ARRIVAL`)
- T1b: token types from content: `THexobjectKey` = code key | content-checked string (`contentKey`, `TOKEN_UNKNOWN_KEY`); `HEXOBJECT_KEYS` only code-named keys; `TOKEN_*` load checks; fixture `test-heaven-gate`; T2 merged into T3
- T1 (S7): gate types carry a transition contract (`enter.transition`, legend `transitionBoard`); `resolveTransition` decides every gate target; `GATES` table deleted; a drawing may set an `arrival` marker; load fails on `TRANSITION_*`
- H2 (GG1): token keys in board data (recipe piece fields, `entryPuzzle.failureEnemy`); progress upcaster 16 → 17 adds the old implied keys; dev preview takes delve params from the first profile

`docs/audits/BOARD-DOMAIN-PLAN.md`

- S6: re-audit, extensibility proof (far-north fixture), metrics 11/13 (M11 walled exit, M12 biome open — accepted as is)
- S5: one board-query module (`world/cell-entry.ts` since BF-3b) for hero movement and arrival; a walled-in exit fails at load (`EXIT_WALLED_IN`; the gate check returns with drawn tokens); chest `FOG_REVEALED`; dev whole board via `HEXOFLAT_DEV_WHOLE_BOARD`
- S4: only the server reveals fog, with the hero's sight everywhere (`revealHeroSight`, `FOG_REVEALED`); a static board projection sends no token under fog; client fog writes removed
- S3: a static board saves only the player state on top of its drawing (`drawingHash` = schema version); drawn ids `board:col:row`, play ids `board:tN`; delve-entrance patch removed
- S2 (partial): camp Book and buildings come from the drawing; strict legend, one letter per token key; recipe `biome`/`params` kept (saved delve generations parse them)
- P2b: one board catalogue derives every board list; code branches on board role, atlas exits checked at load
- P1b: hero profile only (`heroes.data` = origin); progress only from the aggregate, loading state; `progress`/`hero-store` blobs gone
- P1a: legacy game module, `/saves` and old world generator deleted; socket `/` refused

`docs/audits/dimensions-audit-plan.md`

- DA6: immutable `heroes.data.origin`
- DA4b: independent unique instances
- DA4: sprite validator, `resolveBaseSprites`
- DA3b: one vocabulary
- DA3a: `DIMENSIONS` record

`docs/DIMENSIONS-PLAN.md`

- D0–D6: dimension ownership everywhere

`docs/audits/attribute-generator-audit-2026-11-23.md`

- AG1–AG6: equipment rules unified; base crit 5%
- Weapon crit: striking weapon only

`docs/quest-board/QUEST-GENERATOR-PLAN.md`

- 5: `camp-lectern`, generator v2 (manual pilot left)
- 4: web shows offers
- 3: server board lifecycle
- 2: deterministic offers, 14 variants
- 1: shared game-day rule

`docs/architecture/equipment-attributes-plan.md`

- A10: `shield` block sides (partial absorption left)
- Heal-on-block: blocked strike heals, cap 4
- A09: `trophy` grave draws
- A08: `yield` harvest
- A05: `wisdom` extra Will
- A04: `smart-step` free Nth step
- A03: `deft-hands` use price
- A02: `will` capacity
- A01: `fog` sight
- EA5: battle loadout tokens, crit
- EA4: `resolveHeroStats`
- EA0–EA3: attribute registry and generator

`.claude/skills/hexoflat-e2e/SKILL.md`

- Equipment test fixes: waits, fixtures

`docs/architecture/loot-generator-plan.md`

- Token hardening: ceilings, `TokenSupply` (`loot-generator-audit-2026-11-18.md`)
- LG0–LG5g: gear is minted tokens (5c, 5d partial)
- Token names: replaced by EA3

`docs/loot-plan.md`

- L0–L5: chest and grave loot
- CH-P0–CH-P7: one container model (`docs/architecture/container-open-audit.md`)

`docs/architecture/map-architecture-improvement-plan.md`

- Map audit: one-board design kept
- M1–M3: safe tick, `WORLD_ENTER`
- MAPFIX-1: server projection owns position (web-state skill)
- MAPFIX-2: `expectedMapId`
- MAPFIX-3, 3b: clean unmount
- MAPFIX-4, 4b: one map writer
- MAPFIX-5: exhaustive board kinds
- MAPFIX-6: single recovery
- MAPFIX-7: latest request wins
- MAPFIX-M8: stale battle replies ignored
- WHEEL-1: wheel on the board only

`docs/quest-board/`

- Active board host: one mounted board (`active-map-refactor-plan.md`)
- Map object transitions (`map-object-transitions-plan.md`)
- Seeker world entry (`world-entry-plan.md`)
- Seeker cloned field (engine skill)
- Seeker run fixes (web-state skill)
- Exit and victory tool fixes (`docs/architecture/transition-scenarios-audit.md`)
- Seeker chest QC1–QC2b (`more-detailed-treasure-seeker-plan.md`)
- Q0–Q6, QB1–QB3 (same doc; Q5 ambush not built)
- QBU2, QBU3 redesign (`QUEST-BOARD-AUDIT.md`; QBU1, QBU4 not built)

`docs/player-persistence-plan.md`

- D1–D4b-6: server owns hero and world

`docs/shop/SHOP-PLAN.md`

- SG, SH0–SH6: camp trader
- R1–R7: board redesign (`shop-board-redesign-spec.md`)

`docs/INVENTORY-ENGINE-MIGRATION-PLAN.md`

- I0–I6: engine inventory

`docs/stash/stash-board-spec-doc-ref.md`

- S1–S6: stash board

`docs/battle-system/BATTLE-HANDOFF.md`

- B0–B7, B6b: battle v2.1 on squad tokens

`docs/PROJECT-STATUS.md`

- Camp map and stash
- Hex hover card
- Login screen
- App cursors (web-state skill)

Other docs under `docs/`

- Will W0: start 50/50 (`will/WILL-CAPACITY-W0.md`)
- R1, R3: rarity, renamed by DA3b (`RARITY-REALMS-PLAN.md`)
- S1–S5: Skill Tree (`SKILL-TREE-V2-PLAN.md`)
- T1–T4: Return Scroll (`RETURN-SCROLL-PLAN.md`)
- V0–V7: board generator, V7 reverted (`BOARD-GENERATOR-PLAN.md`)
- C0–C2b: drawn boards, editor (`WORLD-MAP-BOARDS-PLAN.md`)
- G0–G6: God Class split (`refactoring/GOD-CLASS-REFACTORING-PLAN.md`)
- Migration 1–10 (`MIGRATION-PLAN.md`)
