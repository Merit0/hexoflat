# hexoflat

Original cooperative tactical fantasy game: turn-based combat on a hex-grid map, card-based character abilities, progression, scenarios, persistent campaign.

Inspired by general tactical dungeon-crawler concepts (including Frosthaven), but must not copy its names, characters, story, texts, artwork, terminology, balance, or other protected content. All mechanics, worldbuilding, classes, enemies, abilities, scenarios, and visual assets must be original.

## Target stack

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

## Non-negotiable architecture rules

1. All game-state changes happen through validated commands (Zod) and produce domain events. No mutating game state outside this pipeline.
2. `packages/engine` must stay importable with zero Vue/browser/Nest/DB dependencies. If a change to engine code requires one of those, it belongs in `apps/web` or `apps/api` instead.
3. Content (heroes, ability cards, enemies, items, statuses, maps, scenarios) is data-driven, validated with Zod, versioned, and kept separate from runtime game state.
4. Architecture must support single-player and drop-in/drop-out co-op: joining an active scenario, transferring control of an existing hero, reconnecting, state sync, snapshots, save/load, replay.
5. Shared game state and components across desktop/tablet/mobile, with platform-specific layouts/interactions layered on top — not forked implementations.
6. E2E-тести шарові й селектор-вільні. `apps/playwright/e2e/**` викликає **тільки** Feature-класи:
   ніяких локаторів, ніякого `page`, ніякого `waitForTimeout` (це enforced ESLint-ом, не
   домовленістю). Локатори живуть виключно в `src/components/*.component.ts`. Стан гри та
   геометрію гексів тести питають у застосунку через `window.__HEXOFLAT_TEST__`
   (`apps/web/src/e2e/`, вмикається `VITE_E2E_HOOKS=true` тільки в e2e-збірці) — жодного
   дублювання логіки `packages/engine` у тестовому коді. Деталі й «чому» —
   `apps/playwright/README.md` і коментарі в `src/framework/base-component.ts`.

## Current status vs. target

Finished phases, newest first. Open work: the dungeon generator plan ([plan](docs/architecture/DUNGEON-GENERATOR-PLAN.md), next D3).

- Dungeon D2c-2: effort step panel on the map, "Will required" for actions at 0 Will (details: docs/architecture/DUNGEON-GENERATOR-JOURNAL.md)
- Dungeon D2c-1: effort step on engine and API: at 0 Will one hex per correct answer (details: docs/architecture/DUNGEON-GENERATOR-JOURNAL.md)
- Dungeon D2b: delves work end to end on server and web, per entrance (details: docs/architecture/DUNGEON-GENERATOR-JOURNAL.md)
- Dungeon D2a: one `DelveRecord` per cave entrance; game day = 500 spent Will (details: docs/architecture/DUNGEON-GENERATOR-JOURNAL.md)
- Dungeon D1: `DelveProfileSchema`, three silesia profiles, linter, entrance tier reaches the cave (details: docs/architecture/DUNGEON-GENERATOR-JOURNAL.md)
- Dungeon D0: board generator hardened; REQ-BOARD-001…011 tested; shipped boards byte-identical (details: docs/architecture/DUNGEON-GENERATOR-JOURNAL.md)
- Dimensions DA6: server sets immutable `heroes.data.origin`; no gameplay effect, hidden in UI (details: docs/audits/dimensions-audit-plan.md)
- Dimensions DA4b: unique templates drop independent instances with generated and authored attributes (details: docs/audits/dimensions-audit-plan.md)
- Dimensions DA4: sprite validator and one fallback chain, `resolveBaseSprites` (details: docs/audits/dimensions-audit-plan.md)
- Dimensions DA3b: one vocabulary; old saves load through readers; no `CONTENT_VERSION` bump (details: docs/audits/dimensions-audit-plan.md)
- Dimensions DA3a: `DIMENSIONS` record is the single source of token types and tiers (details: docs/audits/dimensions-audit-plan.md)
- Gameplay dimensions D0–D6: items, quests, worlds and battles carry dimension ownership and context (details: docs/DIMENSIONS-PLAN.md)
- Attribute audit AG1–AG6: equipment content rules unified and conformance-tested; hero base crit 5% (details: docs/audits/attribute-generator-audit-2026-11-23.md)
- Quest generator 5: `camp-lectern`, generator v2, browser pilot; only the manual pilot remains (details: docs/quest-board/QUEST-GENERATOR-PLAN.md)
- Quest generator 4: web board shows `progress.questBoard` offers and the server refresh price (details: docs/quest-board/QUEST-GENERATOR-PLAN.md)
- Quest generator 3: server board lifecycle: `QUEST_BOARD_SYNC`, `QUEST_BOARD_REFRESH`, saved offer instances (details: docs/quest-board/QUEST-GENERATOR-PLAN.md)
- Quest generator 2: engine plans deterministic offers for fourteen authored variants (details: docs/quest-board/QUEST-GENERATOR-PLAN.md)
- Quest generator 1: shared game-day rule under the progress lock (day-end conditions replaced by D2a) (details: docs/quest-board/QUEST-GENERATOR-PLAN.md)
- Weapon crit: `crit-chance` and `crit-dmg` work on the striking weapon only (details: docs/audits/attribute-generator-audit-2026-11-23.md)
- Equipment A10: `shield` adds block sides, cap 6; partial absorption unfinished (details: docs/architecture/equipment-attributes-plan.md)
- Equipment heal-on-block: a blocked strike heals the shield holder, cap 4 half-hearts (details: docs/architecture/equipment-attributes-plan.md)
- Equipment A09: `trophy` adds grave draws for the lethal weapon (details: docs/architecture/equipment-attributes-plan.md)
- Equipment A08: `yield` adds harvest to axes and pickaxes, cap 2 (details: docs/architecture/equipment-attributes-plan.md)
- Equipment A05: `wisdom` gives extra Will per correct math answer, cap 5 (details: docs/architecture/equipment-attributes-plan.md)
- Equipment A04: `smart-step` waives each Nth paid world step; `progress.paidSteps` (details: docs/architecture/equipment-attributes-plan.md)
- Equipment A03: `deft-hands` discounts item use price; hands compare token ids (details: docs/architecture/equipment-attributes-plan.md)
- Equipment A02: `will` raises capacity without refill, every group, tier ranges, no cap (details: docs/architecture/equipment-attributes-plan.md)
- Equipment A01: `fog` widens sight, cap +2; bag items do not count (details: docs/architecture/equipment-attributes-plan.md)
- Equipment EA5: battle loadout carries tokens; strike pipeline with crit resolver (details: docs/architecture/equipment-attributes-plan.md)
- Equipment EA4: `resolveHeroStats` computes equipment bonuses; server owns hero health (details: docs/architecture/equipment-attributes-plan.md)
- Equipment EA0–EA3: one attribute registry and generator; adjective names; `generatorVersion` 4 (details: docs/architecture/equipment-attributes-plan.md)
- Equipment test fixes: heart range and label; reaction waits; battle fixtures clear timed tasks (details: .claude/skills/hexoflat-e2e/SKILL.md)
- Token hardening: attribute ceilings, `TokenSupply`, unique token identities, inventory schema 3 (details: docs/architecture/loot-generator-audit-2026-11-18.md)
- Token generator LG0–LG5g: gear is minted tokens; LG5c and LG5d are partial (details: docs/architecture/loot-generator-plan.md)
- Generated token names: word length limits (replaced by EA3 adjective names) (details: docs/architecture/loot-generator-plan.md)
- Containers CH-P0–CH-P7: one container model and one `CONTAINER_OPENED` event (details: docs/architecture/container-open-audit.md)
- Loot L0–L5: chest and grave loot, battle collection phase, economy test (details: docs/loot-plan.md)
- Seeker chest QC1–QC2b: quest chest loot on server and web; lost-treasure state (details: docs/quest-board/more-detailed-treasure-seeker-plan.md)
- Map architecture audit: one-board design kept; loot flight and double Pixi start fixed (details: docs/architecture/map-architecture-improvement-plan.md)
- Map M1–M3: presence-safe tick, validated `WORLD_ENTER`, renderer leak e2e guards (details: docs/architecture/map-architecture-improvement-plan.md)
- MAPFIX-1: server projection is the only source of hero position (details: .claude/skills/hexoflat-web-state/SKILL.md)
- MAPFIX-2: world commands carry `expectedMapId`; mismatch answers `MAP_MISMATCH` (details: docs/architecture/map-architecture-improvement-plan.md)
- MAPFIX-3, 3b: board unmount leaves nothing; safe ticker subscriptions (details: docs/architecture/map-architecture-improvement-plan.md)
- MAPFIX-4, 4b: `swapActiveMap` is the one map writer; quest exit loads camp once (details: docs/architecture/map-architecture-improvement-plan.md)
- MAPFIX-5: board kinds are exhaustive `switch` branches with `assertNever` (details: docs/architecture/map-architecture-improvement-plan.md)
- MAPFIX-6: one held-map recovery at a time; failed board start is handled (details: docs/architecture/map-architecture-improvement-plan.md)
- MAPFIX-7: latest map request wins; stale answers keep their effect (details: docs/architecture/map-architecture-improvement-plan.md)
- MAPFIX-M8: stale battle replies change nothing (details: docs/architecture/map-architecture-improvement-plan.md)
- WHEEL-1: hand-cycling wheel listens on the board element only (details: docs/architecture/map-architecture-improvement-plan.md)
- Active gameplay board: `gameplay-board-host.vue` mounts exactly one of world, quest, battle (details: docs/quest-board/active-map-refactor-plan.md)
- Map object transitions: shared placement and WORLD/QUEST/BATTLE/PORTAL destinations (details: docs/quest-board/map-object-transitions-plan.md)
- Treasure Seeker world entry: a treasure-map object on Silesia starts the field (details: docs/quest-board/world-entry-plan.md)
- Seeker cloned field: the field clones the marker map; start trail beside the hero (details: .claude/skills/hexoflat-engine/SKILL.md)
- Seeker run fixes: tool input, camera, hand, status, answer review, resolution timing, pickup refusals (details: .claude/skills/hexoflat-web-state/SKILL.md)
- Exit and victory tool fixes: cave exit returns beside its entrance; hand works after victory (details: docs/architecture/transition-scenarios-audit.md)
- Quest board redesign: QBU2, QBU3 and later tweaks done; QBU1, QBU4 not built (details: docs/quest-board/QUEST-BOARD-AUDIT.md)
- Quest board Q0–Q6, QB1–QB3: board, log, server-held Treasure Seeker; Q5 ambush not built (details: docs/quest-board/more-detailed-treasure-seeker-plan.md)
- Player persistence D1–D4b-6: server owns hero and world; client holds only a projection (details: docs/player-persistence-plan.md)
- Shop SG, SH0–SH6: server-held camp trader with buy, sell, buyback, refresh (details: docs/shop/SHOP-PLAN.md)
- Shop R1–R7: board redesign, discounts with `SHOP_DEAL`, own trade slots (details: docs/shop/shop-board-redesign-spec.md)
- Inventory I0–I6: one engine `InventoryState` changed only by commands (details: docs/INVENTORY-ENGINE-MIGRATION-PLAN.md)
- Stash S1–S6: five-chest stash board, rules in the engine (details: docs/stash/stash-board-spec-doc-ref.md)
- Camp map and stash: starter gear hides in the first stash chest (details: docs/PROJECT-STATUS.md)
- Will W0: new hero starts 50/50; Will comes from the Book of Will (details: docs/will/WILL-CAPACITY-W0.md)
- Battle B0–B7, B6b: battle v2.1 on squad tokens; legacy combat deleted (details: docs/battle-system/BATTLE-HANDOFF.md)
- Hex hover card: framed object card on map and in battle, hover only (details: docs/PROJECT-STATUS.md)
- Login screen: "Path of Will" login with wide and phone layouts (details: docs/PROJECT-STATUS.md)
- App cursors: three custom SVG cursors with one hotspot (details: .claude/skills/hexoflat-web-state/SKILL.md)
- Rarity R1, R3: rarity of three realms (renamed by DA3b); R2 deferred (details: docs/RARITY-REALMS-PLAN.md)
- Skill Tree S1–S5: three schools, six working nodes, Will sacrifice, teleport gates Return Scroll (details: docs/SKILL-TREE-V2-PLAN.md)
- Return Scroll T1–T4: one-use scroll opens a portal to camp and back (details: docs/RETURN-SCROLL-PLAN.md)
- Board generator V0–V7: six-stage pipeline and registries; V7 fog reverted (details: docs/BOARD-GENERATOR-PLAN.md)
- World map boards C0–C2b: static drawn boards and the in-game dev editor (details: docs/WORLD-MAP-BOARDS-PLAN.md)
- God Class G0–G6: stores split into engine modules, services and composables (details: docs/refactoring/GOD-CLASS-REFACTORING-PLAN.md)
- Migration 1–10: monorepo, engine, Pixi, API, Postgres, sync, auth, e2e (details: docs/MIGRATION-PLAN.md)

## Standing rules from finished phases

**Delves and boards**

- Zero Will is never a defeat and never closes a delve (R23; at 0 Will the hero moves by effort steps, `progress.effort` with the answer stays on the server); an entry needs only its price, Will below `recommendedCapacity` asks for a confirm (R24).
- Nothing but `createDelveWorld` builds a cave for play; `POST /player/world/ensure` for `cave` without an open delve answers 404 `NO_WORLD`.
- Run SQL migration `0009_retire_shared_caves.sql` by hand on a `db:push` database (optional cleanup of orphan caves).
- **Delves:** This supersedes every older text about sealing, `sealedUntil`, `respawn-schedule`, `SHARED_CAVE_PROFILES`, exhaustion and fresh dungeons.
- Only `ENTER_DELVE` creates a cave, from the profile of the entrance; `LEAVE_DELVE` is free; death closes the delve for `cooldownDays`.
- A game day ends only after 500 spent Will, every reason counts; UTC midnight, 5 quests and 3 caves no longer end a day. Will capacity is at most 500.
- A cave entrance in a drawing needs `overrides.delveProfileId` (`construction.delveProfileId`)
- **Board generator:** each piece and `TERRAIN` entry needs a `tableRule` and a test title with `STAGE:id`
- **[`WORLD-MAP-BOARDS-PLAN.md`](./docs/WORLD-MAP-BOARDS-PLAN.md):** Part 2 of the plan records how the current map/portal/persistence code works; read it before touching map code.
- **Gate arrival:** normal WORLD gate travel selects a free hex beside the destination map's configured entry object; it never restores the hero's last exploration/quest-marker position. Board-edge crossings keep their arrival-side rule, and Return Scroll portals retain their own linked return coordinates.
- every branch on a board kind is a `switch` with `assertNever`

**Tokens, dimensions and equipment**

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

**World, server and quests**

- The client sends commands, never state: envelope `{ commandId, heroId, aggregate, expectedRevision, command }` over the `/player` socket (`hero:subscribe`, `hero:command`, one active session per hero, `SESSION_TAKEN_OVER`), idempotent by `commandId`, optimistic by revision, journal + ledger written in the same transaction.
- API tests use a real Postgres (`hexoflat_test`, created automatically; `TEST_DATABASE_URL`), e2e resets the worker's hero before each test.
- any new verb or header the browser sends must be added to `apps/api/src/cors.ts`.
- every `DEV_*` is refused unless `e2eFixturesEnabled()` (`start:dev` sets the flag for the dev buttons)
- Web tests that touch the world use `seedFakeSession` (+ `fakePlaceHero` before crossing an exit).
- Tools: `pnpm --filter @hexoflat/api seed-hero|hero-history|hero-rollback`.
- **Server projections:** Build new projections as `projectAggregate({ ...loaded, revision, state })` so the seed travels.
- A hero with `presence: null` (new hero) may enter only the camp; API tests move the hero with `placeHeroIn` (`world-test-support.ts`), web tests with `fakeStandIn(location)`.
- **Expedition documents:** only 3 MB per document remains
- **Expedition documents:** reintroduce key-count and total-size limits if keys become dynamic
- `swapActiveMap` is the only writer of `world.map`/`descriptor`/`currentMapId`/`currentLocationKey`/`worldLoadFailed`
- Rule "drop the render, never the server's effect": an accepted step/action/travel/crossing/portal answer for a map no longer shown goes to `keepStaleAnswer` (caches travelled documents, `reportStaleAnswer`), and `use-presence-route` stops the hand and runs the held-map recovery once.
- Saved domain state can coexist. `useActiveMapContext` owns the active hero position and world/quest object lookup; battle coordinates use `battleHexToOffset`. The host starts/stops the world loop; loading a world must not start it.
- Quest entrance bindings belong to `ServerWorld.questEntrances`, never `IBaseHexobject`; preserve object IDs and migrate legacy saves.
- Quest movement/chest/pickup snapshots must not reset the tool; actual board transitions still do.
- **Quest code ([`Q0-AUDIT.md`](./docs/quest-board/Q0-AUDIT.md)):** read §11 (where quest state and commands go: `QuestRun` inside `ServerWorld`, one `WORLD_QUEST` command, `treasure-field` as a DUNGEON location) and §13 (conflicts K1–K12 between the plan and the server-held world) before any quest code.
- **The QUESTS tab in the hero panel is gone (Oleh, 2026-11-12): the quest board opens only from the board hex, like the Book of Will.**
- Row commands and drag use the instance ID. Artwork, rule localization, and completion counts use the template ID.
- **Quest texts (`quest.<id>.rule`, `quest.<id>.how`):** Both keys are per quest id and registered in `questLocaleKeys()`; a new quest needs both in en and uk.
- The «Board (dev)» panel is hidden unless `VITE_DEV_BOARD_PANEL=true` in a dev build (`composables/dev-board-panel-flag.ts`).
- **Seeker UI:** never inspect the hidden trail to reveal mistakes early.
- Duplicate swords remain allowed when weight and slots permit.
- **Quest board audit ([`QUEST-BOARD-AUDIT.md`](./docs/quest-board/QUEST-BOARD-AUDIT.md)):** Still open from that plan: `REQ-QB-011` / `REQ-QST-034` ids in test names, an API test that the `quest:result` JSON holds no secrets.
- **Lost battle left open (2026-11-10):** the LEAVE BATTLE button stays the normal way out of a lost battle, but a hero who fell and quit or crashed before pressing it is sent home on his next login: `WorldService.settleDefeat` (called by the `/player` gateway before the hero snapshot) closes an ended `defeat` battle like the `close` command (respawn at camp, fresh dungeon). A won or running battle is left alone.

**Will, shop, hero and UI**

- `current` changes only through `grantWill`/`spendWill`, which emit `WILL_GRANTED`/`WILL_SPENT`.
- Camping (`willZone: 'free'` on the location definition) and combat are free, everything else is `'paid'` — one rule, `willZoneCharges`.
- **Hex action `willCost`:** the engine reads it from content, never from the command payload
- A full hero cannot start the Book of Will, so e2e lowers Will with `setWill` first.
- Every Will readout (Hero tab header, Knowledge meter, battle hero card) uses `components/gui/will-number.vue` (logic in `composables/use-will-change.ts`)
- **Max-health bonus rule (`HeroModel.setMaxHealthBonus`):** gear that raises the heart capacity does not heal. A full hero stays full when the maximum grows (3/3 → 4/4 with a +1 shield), a hurt hero keeps his health (2/3 → 2/4). Removing the bonus clamps health to the new maximum and remembers the missing hearts (`bonusHealthDebt`), so taking a shield off and on cannot be used to heal.
- Demonic and Angelic nodes are deliberately priced above capacity during playtesting (forms 1000, upgrades 500 doubling).
- `HeroModel.takeDamage` now kills only at 0 hearts (C2), so half a heart is alive.
- **[`BATTLE-SYSTEM-PLAN.md`](./docs/BATTLE-SYSTEM-PLAN.md):** Decisions D1–D6 (plan §0b): no `CONTENT_VERSION` bump, half-hearts inside battle, hands = `weapon`/`shield` slots, no dice, the plan overrides the mechanics catalogue, no manual browser checks by Claude.
- **Hex hover card:** (2026-11-24, Oleh: gear on a map shows only its name, description and token type; the weapon headline, gear stats, kind, dimension and actions below no longer apply to gear)
- Coins deliberately have no rarity (no light on the map).
- **Shop `coinPrice`:** every price divisible by 20 since 2026-11-11 so 10/20/25/50% discounts stay whole coins
- **Shop:** `sellRate: { num: 2, den: 5 }` in integers only
- The global `button` style adds `padding: 0.55rem 1.1rem`, so small icon buttons must set `padding: 0`.
- E2E: run through `sh scripts/pre-push-e2e.sh <spec>`, plain `playwright test` adopts a dev server without hooks.
- E2E gets loose items with `TakePlacedItemFeature` (places the item next to the hero through the test hook, then takes it).
- The login chunk size-limit is 30 KB now.
- Flags `VITE_AUTH_HERO_CODE|PASSKEY|GUARDIAN_SIGNUP|PLACEHOLDER_LINKS` default ON in `vite` dev and OFF in a production build (`.env.*` is gitignored, so the default lives in `auth-flags.ts`)
- Flag `VITE_SEEKER_QUESTS` (default on outside production).
- **Cursors:** Rules are in the `hexoflat-web-state` skill (Cursors).
- **Trade tab feature flag (2026-11-12):** the Trade tab is locked by default (ice-blue padlock instead of the swap icon, not clickable, tooltip «Trade is not available yet», a locked tab is left for Goods). It opens when `VITE_SHOP_TRADE_TAB=true` (the e2e build sets it in `apps/playwright/playwright.config.ts`) or when the Settings checkbox `settings-trade-tab-checkbox` (visible in every build, off by default) (`ui-settings-store.tradeTabEnabled`, localStorage) is on. Logic: `composables/use-trade-tab-flag.ts` (`useTradeTabEnabled`, `leaveLockedTradeTab`); the server commands exist regardless, the flag only gates the UI.
- **Free shop refresh flag (2026-11-11):** a dev-only checkbox in Settings (`ui-settings-store.freeShopRefresh`, localStorage, shown with `import.meta.env.DEV` like the other dev buttons). While on, `SHOP_REFRESH` is sent with `free: true` and `expectedPrice: 0`; the server honours it only when `devGrantAllowed` (the e2e-fixtures flag, set by `start:dev`), otherwise `FREE_REFRESH_NOT_ALLOWED`. A free refresh spends no Will and does not raise the doubling counter. `previewRefresh` takes the flag as a parameter (it stays pure).
- **Hands are equal (Oleh, 2026-11-24):** a sword, a shield and any hand item fit either hand (`resolveEquipCompatibility`), so they can be swapped between `eq:weapon` and `eq:shield` (two swords or two shields too), and they work the same in both. `slot` in item-types is only the home slot (the tooltip compares with the worn item of the same home slot in either hand). Attack on the Hero tab is the stronger hand. A refused inventory drag shows `stash.error.*` in the action banner (`moveBySlot` returns the reason). The map tool hex keeps the hand chosen by USE: a non-hand tool replaces the hand on an equal priority only when the hex offers an action (`tool-hex-tile.vue`). E2E: `e2e/hero/swap-hands.spec.ts`, plus either-hand cases in `equipment-block` and `equipment-crit`. This supersedes the fixed hand slots of D22 and the inventory migration.

**Architecture and lint**

- ESLint now enforces the result instead of relying on review: `max-lines`/`max-lines-per-function`/`complexity`/`max-depth` in `apps/web/src` and `packages/engine/src` are ratcheted to the current measured maximums (`eslint.config.js`), `import-x/no-cycle` is `error` everywhere except the 6 files in `KNOWN_CYCLE_FILES` (pre-existing, reviewed cycles — mainly Pinia's `use*Store()`-at-module-scope pattern), and `no-restricted-syntax` bans direct `localStorage`/`Math.random()` in `world-map-store.ts` and `hero-inventory-store.ts` specifically (not `stores/**` broadly — `hero-store.ts`, `user-store.ts`, `ui-settings-store.ts`, `game-events-store.ts` were never migrated off them and still use them directly by design).
- every ticker listener in `apps/web/src/render` is added through `subscribeTicker` (`render/ticker-subscription.ts`)
- `render/ticker-guard.test.ts` fails on a direct `ticker.add`/`addOnce` anywhere else in `render/`.
- **Squads ([`B6B-SQUADS-AS-TOKENS-PLAN.md`](./docs/battle-system/B6B-SQUADS-AS-TOKENS-PLAN.md)):** on any map there are only hexobject tokens.
- **Squad action:** dragging the hand or sword onto it shows ATTACK in the tool hex (one top-priority action per tool hex — Oleh's atomic-actions rule; SCOUT exists in the engine at lower priority)
- SNEAK was removed (not approved).
- the board locks hero input and enemy turns while animating (`battleStore.animating`), the engine never waits for visuals.

**E2E slow suite (2026-11-21):** 23 active scenarios whose latest successful local
Allure run exceeded 30 seconds moved to `apps/playwright/e2e/slow/<group>/`.
Default push checks exclude this folder; `pnpm test:e2e:slow` runs it with one
worker, and `E2E_INCLUDE_SLOW=1 pnpm test:e2e:push` includes everything. CI and
direct full Playwright runs retain both suites. Functional tags and impact
selection cover both locations. Details: `apps/playwright/README.md`.

**Player persistence program: where to continue.** Read [`docs/player-persistence-plan.md`](./docs/player-persistence-plan.md), last sections («Старт чату: D4b-4, розвідка (бій на сервері)») first; it holds the finished phases, the open gaps and the exact start of the next chat.

**First public release checklist (2026-11-12, Oleh):** [`docs/release/FIRST-RELEASE-CHECKLIST.md`](./docs/release/FIRST-RELEASE-CHECKLIST.md) — release scope (MUST vs later), roadmap (R0 → foundation → close the loop → first 10 minutes → S1/S2 → R1 → R2) and the R0 audit of every feature against the code. Co-op (D5, S3) moved after the public release.

**Phases 11–12 are deliberately paused** (containerized production deploy for `apps/api`; S3 assets + OpenTelemetry/Sentry) — local dev is already fully covered by `docker-compose.dev.yml`, and there's no real player/business need yet to justify production hosting or observability. Revisit only when that need shows up.

**Battle rules as they stand (Oleh, 2026-10-29 … 2026-10-31):**

- **Turn order.** Initiative is rolled once at battle start (lowest token acts first, round-1 advantage keeps the lower of two) and the same order repeats until the fight ends; there are no re-rolls. The "your turn" tag/chip follows the turn owner (the attacker during a block window), and enemy animations lock hero input (`battleStore.animating`, `enemyTurnPlaying`). The battle starts straight from ATTACK (no deploy card); `squad-flow` prepares the field and calls `battleStore.start()`.
- **Hero turn UI.** The hero card has no ACTION/MOVE bar or "defense mode" tag; the mouse wheel over the board still enters ACTION and cycles hands (internal `ui.stage`). The **Turn cost** panel shows the price of the NEXT action only (`composables/battle-next-cost.ts`: the walk path in MOVE, the tool's use price in ACTION), red when above the Will left; there is no "Moved N steps" text, no planned-cost line and no swap button (engine `swap-item` still exists). The button reads END TURN. Hex colouring in battle is gone (only the real shield sprite is drawn).
- **Enemy row (BATTLE tab, 2026-11-02).** The enemy row's hex token is the plain board sprite (`battle-hex-token.vue` with `plain`: no coloured frame, cover fit, gold glow when it is the turn owner; the hero card keeps the framed token). The six shield pips are gone; instead two hand slots show what the enemy holds (`composables/battle-row-hands.ts`: the item's own sprite, a shield/sword sprite as a placeholder for enemy-only items like the bone blade, the bare hand sprite for an empty hand; tooltip names the item). `BattleCreatureRow.shields` was replaced by `hands`.
- **Strike flow (block window, `battle/reaction.ts`).** A melee strike is picked from where the attacker stands as long as a free neighbour of the target is reachable with the Will left (`reachableRing`). `strike` opens `state.reaction` (stage `block`, 5 s): the defender is active out of turn and raises free shields anywhere on the ring (no confirm-block; `take-hit` or the 5 s `reaction-timeout` closes it), the attacker waits and only sees `shieldsRaised`. Then, in stage `aim` (5 s), an **enemy** attacker aims inside the same command; a **hero** attacker never waits (2026-11-02, Oleh: an NPC defender must not make the hero wait): `finishBlock` resolves at once from the cheapest `aimOptions` hex (his own hex when it is in the ring) and walks there paying the steps, so the stage `aim` now exists only for enemy attackers. The real shields are revealed (2.5 s on the board) and a shield on that hex blocks; no shield or a single option resolves at once. After a hero's attack from the tool hex, if no unused real weapon is left in either hand (a bare hand does not count, `weaponHandsLeft` in `composables/battle-tool-hex.ts`), the tool hex closes by itself (`use-battle-view.ts`); with two weapons it stays for the second hand. Dodge, act-phase guards and the defense-mode movement lock were removed. Enemy AI defends by guessing a ring hex (seeded, not the attacker's), and aims inside the same command (`enemyReacts`, `aimAction`).
- **Sweep.** After a melee strike the weapon hand sweeps all around: every other living enemy of the attacker's side adjacent to the attacker takes the weapon power (`STRIKE_SWEPT`, no block window), never allies or the swinger; ranged weapons do not sweep. Enemy AI therefore stays out of crowds (`isCrowdedAround`: at most 2 around one hero) unless the hero is boxed in (2 or fewer free exits); the hero's `push` opens a box.
- **Content/prices.** `usePrice` is a global content field (`loot.usePrice`, `usePriceOf(key)`); the battle catalogue takes the potion price from the health bottle (no `rules.use`); `content/use-price.test.ts` enforces it. Only the sword, shield and potion exist in battle for the hero (`BATTLE_ITEM_BY_HEXOBJECT`); other items give an empty hand, and USE on a non-battle item in a battle shows "cannot be used in a battle". Changing the weapon/shield slots in a battle sends `set-hands` (4 Will per hand, only in the hero's act turn).
- **Field.** The crypt battlefield has only floor, the border wall and 1–2 saws (ledges, rubble, oil, pillars and boulders are no longer generated; the engine still supports them). A saw hex is never a strike position: `strikeSideHexes` (free neighbours of the target minus saws, `battle-board.ts`) feeds the strike ring, the reach check, enemy AI and the decoy-shield overlay. `BattleState.wounds` (the hex each hit came from, reset every round) is engine data only and is no longer drawn: the procedural blood drops were removed. Every creature that loses health from a swing with a weapon (the target when the hit is not blocked, plus every swept bystander; never a bare hand, never a fully blocked blow) plays the blood splash atlas `public/hex-assets/hex-effects/blood-splash/` (6 frames of 264 px in one `vfx.png`, loaded as a Pixi spritesheet by `render/blood-splash.ts`, drawn by `battle-fx-layer` over the target for the last 45% of the strike; timing in `BATTLE_MOTION.splashStart/splashSizeTiles`). Every strike also floats the damage dealt (never `0`: a blocked blow shows no number). Damage that no blow caused (saw hex, fall, any other `CREATURE_DAMAGED`) plays the same splash and number: the plan turns an uncovered `CREATURE_DAMAGED` into a `shake` step with `damage` (`BATTLE_TIMING.woundMs`), so every actor of either side behaves alike from the upper-right corner of each hit hex for 2 s (`render/layers/battle-damage-layer.ts`, own ticker so it outlives the animation queue; spawned once per strike step by `BattleAnimationQueue.advance` → `frame.numbers`; `BATTLE_TIMING.damageNumberMs`, `BATTLE_MOTION.damage*`); when the target's blow is fully blocked (damage 0) the plan adds a `shake` step with style `soft` (`softShakeMs/softShakeTiles`). The sprite that swings (strike step `toolKey`) and the one in the enemy row hands both come from `battleToolKeyOf(itemKey)` (`render/battle/battle-tool-key.ts`): the item's own sprite, else sword for any enemy-only weapon and shield for an enemy shield, and the bare hand only for no item or `unarmed`. Strike animation: a bare weapon sprite goes round the owner twice in 1 s (`battle-timing.ts`).
- **Refusal order.** `validateStrike` checks the Will before reach, so a hero beside the enemy with less than the strike price (7) gets `INSUFFICIENT_WILL`, never the misleading `NOT_ADJACENT` ("Stand next to it first"); `NOT_ADJACENT` now means no ring hex is reachable with the Will left. **Balance bands are knowingly red and the two tests are `it.skip` in `balance.test.ts` (re-enable them when the shields are reworked)** (1 vs 2 warriors 93.8%, 2 vs the full squad 65.2%) since hero strikes stopped waiting in `aim`; Oleh accepted this (2026-11-02) and will rework the hero's shields later (the hero currently gets an extra shield on the wrong shield type), so do not retune HP/prices or the bands before that; e2e `aim` specs were not re-run.
- **Death.** A kill plays, in order: the strike (with the blood splash), the hit shake, then a `fall` step (`BATTLE_TIMING.deathFadeMs`, token fades in place; plan step from `CREATURE_FELL`). The dead token stays visible until its `fall` ends (`BattleAnimationFrame.dying` → `battleTokenLayer.setDying`), then the grave stays on that hex for the rest of the battle: a dead enemy leaves the skeleton grave sprite `public/hex-assets/hex-constructs/enemy-constructs/skeleton-grave-token.png` (`BATTLE_GRAVE_SPRITES` in `battle-look.ts`, preloaded via `battleAssetPaths`, fitted to `BATTLE_GRAVE_SPRITE_FIT` of the hex), a dead hero keeps the procedural RIP slab (`render/layers/battle-grave.ts`, `BATTLE_GRAVE_LOOK`). Visual only: the engine still treats the hex as free. Add a grave sprite for another side/kind by extending `BATTLE_GRAVE_SPRITES`.
- **Hero data.** The hero store is the single source of truth: the battle starts from the hero's current and maximum health and writes damage/healing back after every command (`followBattleHealth` in `squad-flow.ts`). Battle events are logged to the Events tab (`services/battle/battle-event-log.ts`).
- **Balance (tests currently `it.skip`, see above).** `battle/balance.test.ts` (500 seeds, target bands before the hero strike change): 1 hero vs 2 warriors 60–85% (lowered from 70 when the sweep arrived), 2 heroes vs the full crypt squad 40–60%; warriors have 5 hp, the skeleton king 13 hp.
- **Deadline and hand-off.** The engine refuses shields and aim after the 5 s (`WINDOW_CLOSED`); the cave exit is built into the outer wall of the entry room (border, never the middle). The one-page current state with the code map, tests and open items is [`docs/battle-system/BATTLE-HANDOFF.md`](./docs/battle-system/BATTLE-HANDOFF.md) — read it first in a fresh battle chat.
- **Rendering guards.** The battle board preloads every sprite before its first frame (`preloadTextures(battleAssetPaths(biome))` in `use-battle-board.ts`; add new battle sprites to `battleAssetPaths`). The right hero-board panel and the map pane have hard width bounds (`minmax(0, …)` tracks, `contain: inline-size`, explicit `minmax(0, 1fr)` column in `.hero-board-body`) so long text is clipped instead of stretching the layout; the Battle tab is plain text and tab fonts scale with the panel width (see `hexoflat-web-state`, Layout width guards).
- **Fog.** One reveal rule for every board (the hero hex and six neighbours, `fog-service.ts`; `BY_REGION` is gone); dungeons cover hidden hexes with `fog-hex.png`, the world with `cloud-hex.png` (`fogLookForBoardKind`).

See [`docs/MIGRATION-PLAN.md`](./docs/MIGRATION-PLAN.md) for the phase-by-phase breakdown, acceptance criteria, and the pause notes on Phases 11–12.

**Next up — gameplay content, not infra:** [`docs/EXPLORATION-SLICE-WORKFLOW.md`](./docs/EXPLORATION-SLICE-WORKFLOW.md) is the execution plan for the next chapter of work — the Exploration Vertical Slice (phases E0–E9), built on the frozen design in [`docs/design/exploration-v0.1/`](./docs/design/exploration-v0.1/). It **supersedes** `docs/GAMEPLAY-VERTICAL-SLICE-PLAN.md` (that file is kept as decision history; its Phase A0 seeded-RNG work is pulled into E0, and its Part 1 design principles remain in force). Each phase is scoped to be its own standalone chat — start a fresh conversation per phase using that phase's "старт чату" prompt block, don't mix phases in one conversation. Section 3 of the workflow records seven concrete conflicts between the frozen design docs and this repo (axial vs odd-q coordinates, boolean `isRevealed` vs four-state discovery, missing command idempotency, the combat-outside-the-engine exception, the Scout ladder, co-op scope, `O(n)` tile lookup) — read it before touching any exploration code.

## Design research

[`docs/design/gloomhaven-frosthaven-scout-report.md`](./docs/design/gloomhaven-frosthaven-scout-report.md) (2026-07-24) is a scout report on Gloomhaven/Frosthaven mechanics, UX, and player/community feedback — what to keep as a principle, what to avoid copying, and concrete UX patterns (intent → preview → confirm → explained result, rule trace, AI intent overlay, complexity budgets, drop-in/drop-out multiplayer model). It's design inspiration, not a spec, and must not be a source of copied names/text/art/balance (see the IP constraint above). Consult it before designing new mechanics, cards, scenarios, or campaign/meta systems — especially before tackling the combat design gap noted above, since that report's "Phase 1 — Combat vertical slice" is exactly that unresolved piece.

[`docs/design/tactical-coop-dungeon-crawler-scout-report.md`](./docs/design/tactical-coop-dungeon-crawler-scout-report.md) (2026-08-05) broadens the research beyond one game family: 15+ top coop/solo tactical dungeon crawlers (Descent, Massive Darkness 2, Kingdom Death: Monster, Too Many Bones, Tainted Grail, Middara, Sword & Sorcery, Mansions of Madness, Zombicide, Imperial Assault, Arkham Horror LCG, Sleeping Gods, D&D Adventure System, and others), broken down by hero movement, combat/initiative/AI, crafting/itemization, dungeon/exploration generation, skill trees/hero progression, and quest/campaign/journey structure. Section 10 synthesizes a proposed original Hexoflat model combining elements from ≥2 independent sources per subsystem — same rule applies: design inspiration only, never copy names/text/art/exact formulas.

Add future scout/research docs to `docs/design/` and reference them here.

## Workflow rules

- **Messages about events** (refusals, warnings, results of an action) are shown only by the general warning system (`heroToolStore.setActionMessage` → `action-alert-banner`), never by a board-local message line; e2e asserts on the banner (`QuestBoardFeature.verifyWarning`).
- **Abstract logic is implemented once and reused on every map and for all content** (Oleh, 2026-11-15): hand take/open, the tool hex working state and its timing/animation, refusal texts. Never build a board-specific copy; extract the shared piece first. Known debt: the working state and `durationMs` pause live in world `tool-hex-tile.vue`, the quest field has a copy (`quest-hand-duration.ts` + `actWithTool`) and the battle collection has none.
- **A hexobject is never used by clicking it** (chest, stack, grave, book): only the tool hex acts on it; a click on an empty hex only walks. E2E presses `tool-action-button`.
- Always ask before `git commit` — not just before `git push`.
- **After every finished feature, update the project skills** (`.claude/skills/*/SKILL.md`) and this file with what the feature taught: new commands/hooks/files, new gotchas, changed rules, new plan docs. A feature is not done until the skills describe the code as it now is (stale skills mislead the next chat).
- E2E is grouped by feature (`apps/playwright/e2e/<group>/`, tags `@auth @board @camp @combat @hero @shell`, `@smoke` on single tests). `apps/playwright/impact-map.ts` + `scripts/select-e2e*.ts` pick the groups a diff affects: pre-push runs only those (`E2E_ALL=1` / `E2E_SKIP=1` override), the gating PR does the same in the `e2e-plan` job, pushes to `main` and nightly run everything. Plan: `docs/e2e/e2e-impact-selection-plan.md`; new feature folders must be added to a group's `roots`, `pnpm run e2e:map:check` guards the tags.
- CI (`.github/workflows/ci.yml`) runs lint + typecheck + test + build (parallel), then e2e (gated behind all of those passing), then deploys `apps/web` + the Allure report to GitHub Pages — one sequential pipeline, on every PR (any target branch) and on push to `main`/`game-dev-vite`. It used to be two separate workflows that each ran their own e2e job; merged 2026-08-12 because that duplicated the most expensive job and caused runner queueing on every PR.
