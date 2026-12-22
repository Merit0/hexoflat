# Board generator and delves

## The board depends on nothing (B-2, 2026-12-22)

`boards/` with `map/models/` is the board: model, cells, documents, assembly, queries, seams, exits, terrain. It imports only itself and the leaf files listed in `BOARD_MODULE` of `eslint.config.js`; `import-x/no-restricted-paths` fails any other import from production board code. Never add a token, content, Placement, croupier or world path to that list: move the code out instead.

The board core is the exact list `BOARD_CORE` in `eslint.config.js`. A core file imports only core files and `zod`, with no `import()` in code or types; `BOARD_CORE_EXCEPTIONS` names the temporary exceptions and the phase that removes each (REQ-BOARD-DEP-01..04, `boards/board-core-boundary.test.ts`). `boards/exits.ts` holds only the side ids; `board-creator/drawn-exits.ts` reads exit sides from drawing symbols. `boards/board-queries.ts` is a core file with structural questions only (`cellIndexOf`, `cellAt`, `neighbourCells`). `boards/cell-type.ts` is the core dictionary of cell type ids; what a type means (passable, always visible, drawing symbol, `tableRule`) is in `boards/terrain.ts`, which no core file may import (REQ-BOARD-CELL-01..02). Turbo hashes `eslint.config.js` (`globalDependencies`), so a change to it reruns every task.

- `board-creator/` builds cells only (`createBoardPlan`, `createDrawnCells`, cell pieces in `pieces/`): coordinates, terrain, exits, regions and the border set. The same ESLint rule closes it (`BOARD_CREATOR_MODULE`).
- `board-setup/` turns a drawing or a recipe into a board: `buildStaticBoard(blueprint, fogPolicy?, boardId?)` and `runBoardPipeline(recipe, { boardId, seed, params? })` return the board only and take no game. ESLint closes it too (`BOARD_SETUP_MODULE`); the drawing tools that edit the legend as content are the named exceptions (`DRAWING_TOOL_FILES`).
- No recipe or piece names a token. `openBoard` registers the built board in its game; tokens return with their content groups through the croupier. The legend of a drawing stays content (camp objects, delve entrances) and the builders do not read it.
- `form:drawing` never clips: a drawn cell outside `recipe.frame` rejects the build with `BoardPipelineError`, code `DRAWING_OUTSIDE_FRAME` (REQ-BOARD-STR-11). A new rejection code goes to `ShapeRejectionCode`, `boardRejectionCodeSchema` and both `dev-board.json` files.
- `world/` owns tokens on boards: `placement.ts`, `croupier.ts`, `token-registry.ts`, `token-cells.ts` (`canPlaceToken`, `freeCellNearObject`), `actor-stand.ts`, `token-ids.ts`.
- A test that reads or writes tokens on a built board wraps it with `inTestGame(board)` (`world/game-boards-test-setup.ts`).

## Board generator contracts (D0, 2026-11-25)

Plans: `docs/architecture/DUNGEON-GENERATOR-PLAN.md` (D0–D9) on top of `docs/BOARD-GENERATOR-PLAN.md`. `board-setup/pipeline/registry.test.ts` (REQ-BOARD-011) scans the titles of all engine tests: a new piece or `TERRAIN` entry needs a `tableRule` and a test whose title holds `STAGE:id` (`FORM:blobs`, `CHECKS:shape`). Neck width is measured as the number of vertex-disjoint paths between two linked regions (`neck-width-test-setup.ts`); in `loop` mode the closing passage never touches another one, otherwise `blobs` rejects the attempt with `REQUIRED_RULE_SHORT`. Before a generator change compare board hashes with the old code: board outputs are saved per seed.

## Board catalogue (P2b, 2026-12-01)

`content/boards/board-catalogue.ts` `BOARD_CATALOGUE` is the one list of boards: key = board id = recipe id, `origin` (`static`/`generated`), `role` (`camp`/`surface`/`delve`/`quest`), `dimension`, `recipe`; rows with `location: true` also hold `title`, `willZone`, an optional `drawing` and `atlas` position. A new world board = its drawing + one `surfaceBoard(title, drawing, { x, y })` row + a `>` on the neighbour. Derived, never listed by hand: `LOCATION_KEYS`, `LOCATION_DIMENSIONS`, `CAMP_LOCATION`, `DELVE_LOCATION`, `SURFACE_LOCATION_KEYS`, role guards `isCampLocation`/`isDelveLocation`/`isSurfaceLocation` and `mainBoardOf(dimension)` (`DIMENSION_MAIN_BOARD`, content) in `registry/location-key.ts`; `MapRegistry` (unknown key → `BoardCatalogueError` `UNKNOWN_BOARD`, no `?? 'paid'`); `STATIC_DRAWINGS` (camp included); `BOARD_MODELS` (generated rows); `BOARD_ATLAS`. Code branches on role, never on a board id. Gates carry a transition contract (T1, below); the return portal is allowed by role (`dimensions/world-connections.ts`). Load checks throw `BoardCatalogueError` with a code: ids, one camp and one delve location, main board, and the atlas vs `>` exits (`ATLAS_EXIT_MISSING`, `ATLAS_EXIT_UNRESOLVED`, `ATLAS_EXIT_AMBIGUOUS` for a `>` as near to two sides; `assertAtlasExits` runs when `atlas.ts` loads and in `validateBoardContent`). Leaving a delve goes to the board of the entrance used (`delveEntranceLocation`); the API delve fixture opens from `mainBoardOf` of the camp's dimension. Tests: `registry/board-catalogue.characterization.test.ts`, `content/boards/board-catalogue.test.ts` (fixture board via `vi.doMock` of the catalogue).

## Delve profiles (D1, 2026-11-25)

`content/delves/` (plan `docs/architecture/DUNGEON-GENERATOR-PLAN.md` §3.1): `DelveProfileSchema` (strict, NOWHERE refused), `DELVE_PROFILES`, `delveProfileOf(id)`, linter `delveContentFailures` (`validate-delves.ts`, run by `validateContent`): squads, boss, quests and recipe must exist, a squad of another dimension needs `allowForeign`, each drawn object that leads to a delve location needs a known `overrides.delveProfileId`. `HexObjectFactory` and `HexMapModel.fromJSON` keep it as `construction.delveProfileId`. `CONTENT` is frozen, so a test cannot change a dimension: change the profile instead. Each drawing has 18 cells per row (`BOARD_COLUMNS`); a lost cell fails the linter and every board test. A board exit needs at least two free hexes beside it, or a Seeker trail started on the exit has no room (`NO_ROOM_FOR_TRAIL`). Legend (S2): `LegendEntrySchema` and `LegendOverridesSchema` are strict, the allowed `overrides` keys are `regrowMs` and `delveProfileId`; one letter means one token key in every drawing (`content/boards/drawing-legend.ts`, checked when `STATIC_DRAWINGS` loads: `BoardCatalogueError` `DRAWING_INVALID` or `LEGEND_LETTER_CONFLICT`; `validateContent` lists conflicts as `[legend]`). The dev editor passes `legendLettersOutside(STATIC_DRAWINGS, id)` to `placeHexobjectAt`, so it reuses the letter of the same key or takes one no drawing uses. Nothing places tokens on a static board in code: everything comes from the drawing. The dev board editor save runs `validateContent(drawings)` with the draft in place of the stored drawing and writes nothing on a failure; an entrance placed in the editor has no profile, so add its `overrides.delveProfileId` in the drawing file.

## Recipe validation (A1)

- `prepareBoardRecipe` validates recipe fields and resolves each stage's own registered pieces with their parameter schemas. The catalog, dev model save and pipeline use it. The pipeline prepares the pieces once before attempting to build.
- `delveRecipeProblems` checks that each role names a known generated recipe of the profile's dimension and that the recipe builds for the profile's parameters.

## Board generation diagnostics (A6a)

- Pipeline v3 accepts a unique `streamId` per stage and piece kind. A named piece derives `stage:kind@streamId` and uses that stream seed for nested RNG. Unnamed pieces retain historical labels and occurrence ordering among unnamed pieces. The pinned v1 and v2 dispatch stays available.
- The pipeline records each check rejection and the accepted attempt, including a fallback. `BoardPipelineError.attempts` carries the rejection history when nothing built. The stored world records this summary and hashes the assembled map before world initialization. Legacy worlds without a stored trace load as before.
- The authenticated dev route `GET /player/dev/board-diagnostics/:mapId` reads a stored, indexed world in the caller's active expedition. It requires `HEXOFLAT_DEV_BOARD_DIAGNOSTICS=1` outside production. It returns the generated hash, attempt outcomes and safe rejection codes. The normal world projection omits the stored diagnostics.

## Delve records (D2a–D2b, 2026-11-25)

- One `DelveRecord` per entrance in the optional `progress.delves { opened, records }` (no schema version bump; `projectProgress` strips it, because the record holds the seed). FREE is the absence of a record; `opened` counts the openings and stays. `delveEntranceId` = `<location>.<column>-<row>`. Transitions are pure functions in `delves/delve-record.ts`; the sentences for the table are `DELVE_TABLE_RULES`.
- Commands `ENTER_DELVE` and `LEAVE_DELVE` (`delves/delve-commands.ts`, strict Zod) are not in `WORLD_COMMAND_SCHEMAS`: `travelWorld` issues them for a gate that leads to a delve location or out of an open delve. The check runs before the gate Will is charged. Events: `DELVE_OPENED`, `DELVE_CLOSED { reason, closedUntilDay, mapIds }`, `DELVE_FREED { reason: LEFT|COOLDOWN|LEVEL_LOST, mapIds }`, `DELVE_REJECTED`.
- `delve-access.content.ts` defines authored blocks by map and entrance id. The shared check rejects ENTER_DELVE and adds a blocked flag to the public projection without changing the hero’s record or cooldown.
- Only ENTER_DELVE and DESCEND_DELVE create a level (`createDelveWorld`, from the record: profile, level kind, seed). Leaving, respawn and portals create none. Seed = `deriveStream(worldSeed of the surface, 'delve:<hero>:<entrance>:<counter>')`: the server secret keeps it unpredictable. `delveMapId` is UUID-shaped and new for each opening (token ids and stale-answer guards need that, and the API document key accepts only 36 characters).
- An OPEN delve loads its level by `mapId` (`loadById`) and never compares `recipeVersion`. A missing document starts a new opening (`LEVEL_LOST`).
- D4: the Return Scroll portal pair is deleted until the portal token group returns (last at `9ee192ec`).
- Zero Will is never a defeat (R23, REQ-DELVE-020): no exhaustion, no arrival-hex rule. `WORLD_STEP` at 0 Will answers INSUFFICIENT_WILL; the hero moves by effort steps (below).
- `willCapacityOf` clamps to `KNOWLEDGE_RULES.maxCapacity` (500) after all bonuses.
- `world/travel-types.ts` holds the travel types so that `respawn` and `travel` do not import each other in a cycle.
- D2b: a delve entrance must have `construction.delveProfileId`; DUNGEON travel without it answers `NOT_A_DELVE` before any charge. Static boards get their entrances from the current drawing on every load (S3; spots from `content/boards/delve-entrance-spots.ts`), no code patches them in. Silesia is five boards (atlas: center, `silesia-north`, `-west`, `-east`, `-south`); touching boards share one edge line (REQ-BOARD-013; `boards/board-seams.ts` holds seam geometry only, on the one 18x17 grid: `isOnEdge`, `mirrorAcrossSeam`, `seamCoordinates`, `inwardNeighbours`; `board-setup/board-linter.ts`: `lintSeam` per atlas pair; `world/hero-placement.ts`: `seamArrivalHex` lands straight past the mirrored exit, `landingBehindExit` is the resting spot, REQ-BOARD-LAND; the centre has 1-hex N/S gorges and 3-hex W/E passages, rows 7–9); entrances: north on `silesia`, west on `silesia-north`, south on `silesia-south`. A static board is saved as player state, not as a map (S3, see `server-world.md`). Only a legacy full-format STATIC document whose `descriptor.drawingHash` differs from the current drawing is still rebuilt on load (REQ-BOARD-012, `rebuildOutdatedDrawing` in `world/refresh-static-drawing.ts`, called by API `loadWorldDocument`): it keeps `mapId` and `worldSeed`, loses local changes (Q8 reset), keeps the hero's hex if it is open ground (else the entry hex) and waits while a battle or engagement is open. Leaving puts the hero beside the entrance of the record.
- `TravelArrival.removed` lists the level documents that a transition ends (`removedWorlds`): never save them and never list them in `touched`. A missing or stale level at login is save recovery, not a transition: `releaseLostDelve` (`delves/release-lost-delve.ts`) frees the record (`LEVEL_LOST`), its portal link and keys; the API `recoverLostBoard` then puts the hero in camp through the shared `placeHeroIn`.
- `progress` reads only v20. The stored `delves` is stripped from the projection; the client gets `delveEntrances` (`projectDelves`: `status`, `closedUntilDay?`, `recommendedCapacity` per entrance id). The two names differ on purpose: a projection written back as stored state must fail the strict schema.
- API: `world/world-index.ts` is the only reader and writer of `srv-index` (`{ <surface>: mapId, delves: { entranceId: [mapId] } }`). `ensure('cave')` returns the held level, or 404 `NO_WORLD`; nothing but `createDelveWorld` builds a cave for play.

## Delve levels (D3a, 2026-11-25)

- `delves/delve-levels.ts`: `planDelveLevels` rolls the cave count (`deriveStream(seed, 'cave-levels')`) when the delve opens: `entry`, 0..N `cave`, `boss`. A2 pins `recipeVersion` when planning; `buildDelveLevel` adds the `mapId` and emits `DELVE_LEVEL_BUILT`. `openDelve` builds level 0. `currentLevelOf` returns a built level or throws. Old one-level records (`cave` at index 0) still load.
- A2 stores `DelveRecord.generation` with copies of the recipes and parameters per role, the board pipeline version and the selected entry quest. It is server-only. Progress v18 requires the captured plan, and its recipes hold cell data only. Unbuilt levels use its recorded pipeline and boss victory uses its pinned boss key.
- Preserve old pipeline entry points, piece implementations, compatible recipe readers and seed rules when adding a new generation version. `delve-generation.test.ts` rebuilds a pipeline 1 plan after a save round trip. Dispatch fails explicitly for an unsupported version.
- `delveLevelBoard(profile, kind)` maps each role to the profile's `entryRecipe`, `caveRecipe` or `bossRecipe` and passes `tier`; the boss level also gets `boss` and `bossTier`, which the drop context reads. The roster stays in the profile until the squads group returns.
- `DESCEND_DELVE` / `ASCEND_DELVE` (only `travelWorld` issues them) emit `DELVE_LEVEL_ENTERED { from, to }`. `delve-descent` is an ordinary gate (contract `LEVEL_DOWN`, 2 Will); `cave-exit` is the way up on every level: `upwardCommandAt` answers ASCEND or LEAVE. Both cost 0 Will. A built level keeps its remembered hex, a new one puts the hero beside `cave-exit`. A lost neighbour level frees the delve (`LEVEL_LOST`) and puts the hero beside the entrance. A level change is not a trip.
- H2 (GG1): pieces and delve world code name no token key. `delveLevelBoardOf` is in `delves/delve-level-keys.ts`. REQ-GEN-KEY-01 scans the source with no exceptions.
- Only the fight with the boss squad drops one tier higher (`tierOfSquad`, `fightDropContext`); the level itself keeps the tier of the profile.
- Projection: an OPEN entrance has `level { number, total }`, and `inside: true` when the hero stands in it; no map id. The answer of a travel never lists in `touched` a world of the location the hero arrives at.
- `BOARD_MODELS` files must be byte-identical to `serializeBoardModel`: a model cannot spread another one. Tests: `delve-world-test-setup.ts` (`inside`, `through`, `rich`), API `standBesideObject`. The `cave` fixture puts the hero on the entry level, which has no chest and no squad.

## Delve watchers (D5a, 2026-11-26)

- `squadWatchRadius` uses the token’s optional `visionRange` override and otherwise the maximum member radius from `BATTLE_CREATURES`. Runtime zones require `watcher: true` on every map. `squadSees` uses hex distance through fog. The generator keeps its conservative spacing for all squad tokens to preserve pinned layouts.
- For D5b, `projectTileForClient` computes the range before masking unscouted members. `projectSquads` gives revealed tokens with `SquadView.zoneRadius`, and `squadSees` tests zone coverage at any hex.

## Board effects and hidden objects (D6a, 2026-11-26)

- `effects/registry.ts` defines each effect's schema, pure `run` and `tableRule`. `applyEffectsCommand` applies the validated changes in order. Each applied effect emits `EFFECT_APPLIED { effectId, target }`. Targets are board coordinates. `start-battle` uses the existing squad engagement for the named hero.
- Board fog is content (G2b): optional `fog: 'SIGHT' | 'NONE'` on the recipe (`RecipeSchema`, default `SIGHT`) and on a static drawing (`StaticBoardDrawingSchema`; `staticRecipe` takes `options.fog ?? drawing.fog`, the camp sets `NONE` in the catalogue so its drawing hash stays). `fogPolicyOf` maps it to the map's runtime `FOG`/`ALL_REVEALED`; `NONE` is revealed in full by `initFog` at build, with the same FOGGED projection and no client branch. An unknown value fails content load. Saved recipes use the current fog vocabulary. Test-only fixtures: `world/fog-none-test-setup.ts`.
- Saves keep `hiddenObject`. World and tile diff projections drop it. Normal fog and interaction read the visible object. Existing level documents keep their layout.

## Guarded chests (D7, 2026-11-27)

- Guarded chests are not placed: their generator piece returns with the loot and squads groups. `chestChance` and `guardedChestChance` stay in the profile.
- The squad’s `creature.guards` holds the chest id. `start-battle` on the chest engages all linked squads. After victory a successful OPEN grants `delve-key` into the bag alongside ordinary chest loot.
- `delveMapId` binds the inventory item to the level. Gate travel validates that the key is in the bag, charges the existing ENTER price, applies `unlock` and uses the key. Closing a delve removes its keys from the bag and stash, including when the API recovers a missing level. REQ-BOARD-008 includes any detour to open the chest and the guards’ costs.

## Transition contract (T1, 2026-12-03)

- A gate type declares `enter: { type: 'WORLD', transition }` (`content/transition-contract.ts`): `from` board roles, `to` (`BOARD {board}`, `DELVE`, `LEVEL_DOWN`, `LEVEL_UP {orphanBoard}`, `VISIT_EXIT`), `arrival` (`RETURN_GATE` for `BOARD`, `VISIT` otherwise) and optional `crossesDimension: true`. One placement may override in its legend: flat `transitionBoard` (only for a `BOARD` contract) and `transitionCrossesDimension`; they stay in `map.config`, the projection strips them.
- `world/resolve-transition.ts` `resolveTransition(tile, ctx)` is the one target decision for travel, delve entry, descent, the way up and the boss portal: a role outside `from` answers `DIMENSION_RELATION_FORBIDDEN`; `LEVEL_UP` is ASCEND or LEAVE of the open visit, else its `orphanBoard`. `transitionCrossingRefusal` refuses a dimension change the contract does not allow. Edge exits stay inside the dimension (`crossEdge`).
- `findEntryHex` order: the gate back (`transitionNamedBoard`, `map/transition-contract-of.ts`), the board's `entryObject`, the drawing's `arrival` marker (`{ columnIndex, rowIndex }` on open ground, kept by the editor round trip; `arrivalCellAt`), then an exit. The role table `GATES`/`gateConnects` is deleted.
- Load (`assertTransitionContracts`, run when `resolve-transition.ts` loads and in `validateBoardContent`): `TRANSITION_UNKNOWN_TARGET`, `TRANSITION_CONTRACT_MISSING`, `TRANSITION_WITHOUT_ENTER`, `TRANSITION_FOREIGN_DIMENSION`, `TRANSITION_NO_ARRIVAL` (a `BOARD` or orphan target without gate back, entry object or valid marker) (`BoardCatalogueError`). Test fixture: `content/boards/transition-fixtures.ts` (camp gate to an empty Heaven board via `vi.doMock` of the catalogue, engine and API). Tests REQ-TR-01..06.

## Boss and exit portal (D8, 2026-11-27)

- `cave-boss` v3 places a hidden `delve-exit-portal`. Closing a won battle on that level marks the open record only if the engagement included `profile.boss.squad`. The same answer emits `DELVE_BOSS_DEFEATED` and applies `reveal-object`; the board reply projects revealed cells.
- The exit portal uses `WORLD_TRAVEL` and the internal `EXIT_BOSS_DELVE` command. Its free ENTER returns the hero beside the drawn entrance. Ascent retains the victory. The entrance exit or actual Return Scroll travel also closes as `BOSS`, releases the levels and discards their keys.
- Old boss boards load in place with no migration (G3/GG13 removed the legacy portal cover and the departure victory; no saved boss level below recipe version 3 existed).

## Effort step (D2c-1, 2026-11-25)

- At 0 Will outside the camp a hero moves one hex per correct answer. Rules: `world/effort-world.ts` (`requestEffortStep`, `answerEffortStep`), `effort/issue-challenge.ts`, `effort/effort-state.ts`; table sentence `EFFORT_TABLE_RULES`. Commands `REQUEST_EFFORT_STEP` / `ANSWER_EFFORT_STEP` are map-bound world commands.
- The question is the Hall one (`generateHallQuestion` with `knowledge.history` and its own `recent`). Effort steps read the Hall history and never write it. The seed is a hash of `worldSeed`.
- `progress.effort` is server-only (it holds the answer). `projectProgress` deletes it and adds `effortChallenge` (question only), only while it can be answered: 0 Will, same map, same hero hex. Any new place that sends progress to the client must use the projection.
- `WORLD_MOVE_TO` and a correct `ANSWER_EFFORT_STEP` share `walkRoute` and `stepWithPayment`. Effort follows the one adjacent hex from the challenge. It clears the challenge and adds one step without charging Will, incrementing `paidSteps`, or advancing game-day Will.
- A request validates the target without a move; an answer validates it again. A wrong answer is an applied command (the new challenge must be saved).

### First-level puzzles

The level 1 entry puzzle (`secret-path`), its `entryPuzzle` profile settings and the `clear-fog` effect are deleted since H-1 (last at `167b9bfa`). They return on `Placement` + `Croupier`, and reveal cells only through `BoardExplorer.reveal`.

A wrong choice after the hints persists the failed route until its final step places a squad with world vision 0. The placement preserves a way back. Leaving through the cave exit or Return Scroll after a wrong guess closes the entrance for the cooldown.

- A static recipe has no `version`. Its schema version is the drawing hash and it has no `boardGeneration`. The static save stores reveal state and cell changes. Generated boards save their cells. `boardGeneration.hash` comes from `cellAnchoredTokenIds(map)`. New runtime placement uses `placeNewToken` and a single Croupier sequence per game, persisted separately from the boards. Battle still has its own participant ID sequence.

## Camp fog

Camp fog is declared by `CAMPING_BOARD.fog: 'NONE'`. Static drawing hashes describe the layout, so moving fog policy into the drawing preserves saved camp state (REQ-BOARD-014).
