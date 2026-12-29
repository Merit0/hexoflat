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

1. A finished phase = one line here; the last 10 stay, older ones move to the journal («Завершені фази»). Read only the 2 newest journal rows.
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
- Gate arrival: free hex beside the destination's entry object (for a portal: a free cell beside the portal back), not the last position; a built delve level keeps its remembered hex.

Server and web

- Command envelope `{ commandId, heroId, aggregate, expectedRevision, command }`, idempotent, revision-checked, journaled in one transaction.
- Login shell knows no game: `user-store` is auth only, game code navigates via `appRouter()`, content is validated in the API, never in the browser.
- `updateBoardSnapshot` reduces server replies and `swapActiveMap` installs the active snapshot. A late answer drops the render, never the server's effect. Tickers only via `subscribeTicker`.
- New verbs/headers go to `apps/api/src/cors.ts`. `DEV_*` needs `e2eFixturesEnabled()`. Expedition documents: 3 MB each.
- Tools: `pnpm --filter @hexoflat/api seed-hero|hero-history|hero-rollback`. Data SQL (`0009`, `0012`, `0013`) is run by hand on the dev DB (it keeps no drizzle journal). A document format keeps its name only when the new reader accepts every earlier valid document without conversion and with the same meaning; any other change needs a new format name. This gives no rollback: old code can refuse a new document.
- Stack decisions: Drizzle, custom JWT, Playwright, REST + WebSocket; no Prisma, Keycloak, Cypress. No new import cycles (`KNOWN_CYCLE_FILES` is frozen).
- E2E groups and tags: `apps/playwright/README.md`.

Tokens and economy

- Vocabulary: `dimension` = world, `tokenType` = Spark/Idol/Gloom/Alien, `tier` = base/unique, `light` = glow.
- No read-time key translation, no token id with a seed; ids via `tokenSourceIdOf`; gear needs `TokenSupply`. Prices divisible by 20, read from the token; `loot-economy.test.ts` stays in band.
- Attributes: only weapons, shields, armor, boots, gloves, helmets; no generator growth; no second Wisdom (A06); A07 deferred, Focus last (A16); AG7 on request.
- LG5d, LG5e steps 4–5 wait for Oleh. Battle balance tests stay skipped until shields are reworked.

Rules from earlier phases

- Board core (`BOARD_CORE` in `eslint.config.js`) imports only itself and `zod`; `boards/`, `map/models/`, `board-creator/` and `board-setup/` import no tokens, `Placement`, croupier or content. The core knows only `CELL_TYPE_IDS`; passability, visibility and symbols are in `boards/terrain.ts`, who may stand or step in `world/cell-entry.ts`, hero landing in `world/hero-placement.ts`.
- A board has exactly `id`, `mapId` and `cells`; a cell has `coordinates`, `cellType` and an optional `mapConnector`. The constructor copies, checks (`assertBoardCells`: 18x17 grid, no duplicates, a connector on the edge of its side), sorts and freezes. `background` belongs to `ServerWorld`; the opener passes `fogPolicy` and `mapId` (a static board its own key, delve levels `DELVE_LOCATION`).
- `runBoardPipeline` is the only builder of a new board, and every world board opens through `openBoard`. There is no (0,0) fallback: `NO_ARRIVAL`. Tests draw with `testBoard({ drawn })` or `drawnBoard`. `coordinateKey` is the one cell key.
- `srv-index` names the owner map of a stored board; another `locationKey` in the document is refused.
- Only `Croupier` writes `Placement`, places or moves tokens and mints ids (`play:tN`; drawn tokens `<boardId>:c:r`); ESLint lets no other module import `placement.ts`. `new GameBoards(` stands only in its owner modules; tests take `testGame()`.
- The hero is a token of kind `hero`; read its cell with `heroCellOf`. The web keeps no hero position. Session start enters the camp for a hero without presence.
- `BoardExplorer.reveal(cells, reason)` is the only way to explore, and only the server reveals. Content `fog: 'NONE'` turns fog off. Tokens and squads under fog never reach the client; `tokenEvents` use the snapshot visibility.
- A token type is content, not a union: `contentKey` for keys that code does not name. A foreign-dimension placement is refused (`FOREIGN_DIMENSION`).
- Drawing legends are strict: one letter per token key. A gate type carries its transition contract (`enter.transition`), and `resolveTransition` decides the target; load fails on `TRANSITION_*` and `EXIT_WALLED_IN`. Code branches on board role; board lists come from the one catalogue.
- Return targets come from `journeyOf(progress)`, derived and never stored; its top equals presence. Only `closedVisitBoards` deletes visit boards.
- The web sends one `WORLD_MOVE_TO` per explored target. The server plans the route, reveals step by step and crosses seams in the same command; a move to the occupied connector crosses without a step; a refused step names its cell in `walk.at`. `KNOWLEDGE(step)` and effort answers use the same walker.
- Every reply with a loaded board carries a validated `reach` tree (early refusals do not load the board). Hover follows `reach.via` with the Will cost and clears during movement and battle. A step reply carries the `revealed` cells and the tokens on them with `options` (`revealedTokens`); travel carries the full snapshot. A replay returns the current hero and reach, or `NO_WORLD`.
- World rendering reads snapshot cells by `boardId`: no client map model, and the web initializes no world RNG. The hover card (`apps/web/src/token-card/`) builds its data from the content of the token kind; icons and group colours live only in `token-card-look.ts`, with a default, and no game rule reads it.
- A service replays only its own journal record: another `aggregateKind` or command type is `FORBIDDEN`. Retries return stored events without conversions. A command for another map is refused by `expectedMapId`.
- An unsupported format (`SAVE_FORMAT_UNSUPPORTED`, with the reset instruction in the web) differs from a damaged save (`SAVE_DOCUMENT_INVALID`). A reset replaces the rows in one transaction; a rollback needs a versioned current snapshot.
- Squad ids never reach the client; battle ids are opaque. Shield sides come only from content, and item tooltip rows come from token attributes.
- Tools: an actor always has two hands (`<actorTokenId>:hand:<slot>`), never inventory items; each world snapshot carries `tools`, and `tools/` imports only itself and `zod`. The wheel over the board or USE on a hand in Inventory takes it out, Esc or "-" puts it back; a taken tool closes an open step question. `banner-message-store` knows no tool and owns the 3 seconds of a message. A refused hero move changes nothing.
- A skipped test needs `@needs-tokens:<squads|portal|drawn|tool|quest>` in its own title (ESLint).
- `heroes.data` is only the immutable origin; progress comes only from the aggregate. Base crit is 5%; a weapon's crit counts only for the striking weapon.

Roadmap

- Migration phases 11–12 paused; co-op after release (`docs/release/FIRST-RELEASE-CHECKLIST.md`).
- Read first. Exploration: `docs/EXPLORATION-SLICE-WORKFLOW.md` §3. Maps: `docs/WORLD-MAP-BOARDS-PLAN.md` Part 2. Quests: `docs/quest-board/Q0-AUDIT.md` §11, §13. Persistence: `docs/player-persistence-plan.md`, last sections.

## Finished phases (last 10)

Older phases with their docs: «Завершені фази» in `docs/architecture/DUNGEON-GENERATOR-JOURNAL.md`.

- RT-3: a confirmed `FRONT` → `BACK` change of a token on the open board plays one flip of 850 ms (`render/token-flip.ts`: lift, turn, landing with a small bounce). It knows no resource, tool or outcome: the token layer starts it when the face of a held node changes. The first snapshot of a board, a refusal and `prefers-reduced-motion` play none. `services/world/token-flips.ts` names the tokens that turn now: they offer no action and no hover card. A CUT or MINE click hides the tool at once, and the hero is busy until the token lands (REQ-RT-066..078).
- RT-2 (final): a cave that a pool reveals is a single-use entrance. The pool entry declares `lifecycle: { consumeOn: 'SUCCESSFUL_RETURN' }`, the first flip saves it in `twoSided.lifecycle`, and ENTER writes `originTokenId` into the delve record. `consumeOrigin` (`world/single-use-entrance.ts`) lets the Croupier remove that token on `LEAVE_DELVE` and `EXIT_BOSS_DELVE` only, with the event `ENTRANCE_CONSUMED`; a drawn cave has no origin and stays. `countWeightsByType` in an attribute profile gives a type its own counts: an axe and a pickaxe roll 0 or 1. `ATTRIBUTE_COUNT_UNSATISFIABLE` refuses a count above the pool at content load, and for a tool also in the generator (REQ-RT-049, 053..065).
- RT-2 (content): the shipped tree and rock can be harvested. The pool `tree` gives a Wooden Log (100); the pool `rock` gives a Stone (75), a Diamond (20) or a cave entrance (5) with `silesia-cave-north`. A pool entry can carry `initialState: { construction: { delveProfileId } }`; the first flip copies it into `twoSided.back` with the outcome. Content load refuses a pool cave without a known profile, and ENTER with a bad saved profile is the refusal `UNKNOWN_DELVE_PROFILE`. The two harvest quests count `RESOURCE_HARVESTED` by `action` and `hexobjectKey`; `RESOURCE_GATHERED` and the attribute `yield` are deleted (REQ-RT-021..037, 048..052).
- RT-2: a resource token has no amount, availability, yield or regrowth, and a tool has no durability or wear. One token is one unit; a pile is tokens (`stack.max`, `instances`). The camp allows no harvest: `interactionOptions(kind, tools, locationKey)` drops `CUT` and `MINE` on a board with the role `camp`, for the projection and for the command (`INVALID_ACTION`, nothing changes). The formats are now `placement-v3`, `drawn-tokens-v2`, inventory 8 and progress 22; an older save is `SAVE_FORMAT_UNSUPPORTED` and needs a reset. The durability of a sword and a shield stays (REQ-RT-038..047).
- RT-1: `CUT` and `MINE` are actions of `WORLD_INTERACT`. A token can be harvested when its kind declares the action and `twoSided`; one of the two is not enough. `actOnToken` (`token-interaction/interact.ts`) runs TAKE, CUT and MINE after the checks that ENTER uses. `harvestTarget` (`harvest-token.ts`) pays the price of the content (CUT 1, MINE 2), turns the token with `flipToken`, and removes it only when the outcome is `EMPTY`. The event `RESOURCE_HARVESTED` names the outcome, and the reply carries `touched`. The tool must be in a hand and have the item type action. A harvest gives no item (REQ-RT-001..020).
- TS-3: `twoSided: { back: { type: 'POOL', poolId } }` names a pool of `content/back-pools.content.ts`: entries with an integer `weight` and an `outcome`, `{ type: 'TOKEN', hexobjectKey }` or `{ type: 'EMPTY' }`. `outcomeOf(token, worldSeed)` (`world/back-outcome.ts`) is the one draw: it depends on the private world seed, the kind and the id. `flipToken(map, id, worldSeed)` stores the outcome in `twoSided.outcome` together with the face; the Croupier refuses to replace or clear it. An empty back has no behavior: `activeBehaviorOf` is `null`, the client gets `activeKind: null` and no options. A front never names its outcome (REQ-TS-035..054).
- TS-2: `twoSided: { back: { type: 'TOKEN', hexobjectKey } }` in content names the kind whose behaviour a turned token shows. `activeBehaviorOf` (`world/active-behavior.ts`) is the one resolver; options, execution, price and effect read it through `behaviorOn`. The id, the kind, the stack and the collision stay physical. `TAKE` is a new action of the hand: `takeToken` puts an item token into the bag through `pickupStack`, then removes it. `twoSided.back` keeps the state of a construction back, such as `delveProfileId`. `backFaceFailures` checks the reference at content load: a back is an item with `TAKE` or a construction with a `WORLD` gate. The client gets `activeKind` only on `BACK` (REQ-TS-017..034).
- TS-1: a token kind that declares `twoSided` in content has two physical sides. The token holds `twoSided: { activeFace: 'FRONT' | 'BACK' }`, starts on `FRONT`, and always names its face; a save without the field opens on `FRONT`. `flipToken(map, id)` (`world/token-flip.ts`) is the one flip: it turns the open top token both ways through `Croupier.changeTokenState`, and refuses with `HIDDEN`, `TOKEN_COVERED` or `TOKEN_SINGLE_SIDED`. It is no player command, and the caller checks fog, distance and tool. The client gets only `face` (REQ-TS-001..016).
- TF-2c: saved progress wins over the drawing. Played tokens and `CHANGED` drawn tokens keep their cells; an untouched drawn token that does not fit is deferred, and a drawn stack fills only the free room. The record `DEFERRED` in `drawn-tokens-v2` is no removal: it holds until the drawing changes, then the token is offered again. `effectiveLayout` decides with `fitsItsCell`, for the hero placement and for the laying. Two tokens of saved progress that cannot share a cell stay `SAVE_DOCUMENT_INVALID`. Open tokens above hidden ones load (REQ-TF-082..095).
- TF-2b: a token kind that declares `stack: { max }` in content lies in an open stack of its own kind on one cell; the rock has 5. `world/token-stack.ts` is the one cell rule (`fitsItsCell`), and the Croupier asks it on every placement, move, load and state change. A drawing gives the count with `instances`. `accessibleTokenOf` names the top token; an action on a covered one is `TOKEN_COVERED`, and its `options` are empty. Route, price and effect of ENTER read the same token (`GateTarget`). After a load played tokens lie above the drawn ones; a new order of drawn tokens is not saved (REQ-TF-066..081).

## Imported Claude Cowork project instructions

Check this original cooperative tactical fantasy game with turn-based combat on a hex-grid map, card-based character abilities, progression, scenarios, and a persistent campaign.

The game may be inspired by general tactical dungeon-crawler concepts, including Frosthaven, but must not copy its names, characters, story, texts, artwork, terminology, balance, or other protected content. All game mechanics, worldbuilding, classes, enemies, abilities, scenarios, and visual assets must be original.

We should use Vue 3, TypeScript, Vite, Pinia, and PixiJS for the frontend and game board. Use Node.js with NestJS for the backend, PostgreSQL for persistent data, Zod for runtime validation, Vitest for unit tests, and Cypress for end-to-end tests.

Update the game around an independent pure TypeScript game engine that does not depend on Vue, browser APIs, NestJS, or the database. All game-state changes must happen through validated commands and produce domain events.

Use a data-driven content system for heroes, ability cards, enemies, items, statuses, maps, and scenarios. Content must be validated, versioned, and separated from runtime game state.

Design the architecture to support single-player and drop-in/drop-out cooperative multiplayer, including joining an active scenario, transferring control of an existing hero, reconnecting, synchronizing state, snapshots, save/load, and replay.

Support adaptive desktop, tablet, and mobile interfaces using shared game state and components but separate platform-specific layouts and interactions.

Start with a small playable vertical slice: one hex map, one or two heroes, several ability cards, two enemy types, basic enemy AI, movement, attacks, initiative, status effects, and victory or defeat conditions.
