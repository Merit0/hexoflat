# Board generator and delves

## Board generator contracts (D0, 2026-11-25)

Plans: `docs/architecture/DUNGEON-GENERATOR-PLAN.md` (D0–D9) on top of `docs/BOARD-GENERATOR-PLAN.md`. `boards/pipeline/registry.test.ts` (REQ-BOARD-011) scans the titles of all engine tests: a new piece or `TERRAIN` entry needs a `tableRule` and a test whose title holds `STAGE:id` (`OBJECTS:squads`, `TERRAIN:saw`). `where` of object rules is a closed Zod object in `pieces/rules.ts`, not a registry. Neck width is measured as the number of vertex-disjoint paths between two linked regions (`neck-width-test-setup.ts`); in `loop` mode the closing passage never touches another one, otherwise `blobs` records the required shortfall `blobs:loop` (add `{ kind: 'required' }` to the checks of a loop recipe). REQ-BOARD-008 (D3a): every leg of a level (worst arrival hex to the next descent, plus SCOUT + ATTACK of the squads on the shortest route and the ENTER price) is at most `recommendedCapacity`; the worst legs on 500 seeds are entry 25, cave 29, boss 32. Fix data, not the rule. Before a generator change compare board hashes with the old code: board outputs are saved per seed. Piece tests use `piece-test-setup.ts` (`draftFrom`, `probeRecipe`).

## Delve profiles (D1, 2026-11-25)

`content/delves/` (plan `docs/architecture/DUNGEON-GENERATOR-PLAN.md` §3.1): `DelveProfileSchema` (strict, NOWHERE refused), `DELVE_PROFILES`, `delveProfileOf(id)`, linter `delveContentFailures` (`validate-delves.ts`, run by `validateContent`): squads, boss, quests and recipe must exist, a squad of another dimension needs `allowForeign`, each drawn object that leads to a delve location needs a known `overrides.delveProfileId`. `HexObjectFactory` and `HexMapModel.fromJSON` keep it as `construction.delveProfileId`. `CONTENT` is frozen, so a test cannot change a dimension: change the profile instead. Each drawing has 18 cells per row (`BOARD_COLUMNS`); a lost cell fails the linter and every board test. A board exit needs at least two free hexes beside it, or a Seeker trail started on the exit has no room (`NO_ROOM_FOR_TRAIL`). A new non-resource object on silesia raises each `dirtyTick` snapshot of web `world-map-swap-paths.test.ts` by 1 per load. The dev board editor save runs `validateContent(drawings)` with the draft in place of the stored drawing and writes nothing on a failure; an entrance placed in the editor has no profile, so add its `overrides.delveProfileId` in the drawing file.

## Recipe validation (A1)

- `prepareBoardRecipe` validates recipe fields and resolves each stage's own registered pieces with their parameter schemas. The catalog, dev model save and pipeline use it. The pipeline prepares the pieces once before attempting to build.
- `delveRecipeProblems` checks the configured gate, onward object, visibility and required checks for each role. It builds a deterministic sample for the profile and checks reachable objects, the entry quest and the boss in the deep room. The dev save validates the proposed replacement against the roles that use its id before returning a file to write.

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
- D4: the Return Scroll pairs a delve portal with one in camp. The delve stays `OPEN`. The camp end loads the original `mapId` and uses the level's saved `heroCoordinates`. `WORLD_PORTAL_FLEE` closes only the held delve for `FLEE`, releases every built level and preserves `progress.health`.
- Zero Will is never a defeat (R23, REQ-DELVE-020): no exhaustion, no arrival-hex rule. `WORLD_STEP` at 0 Will answers INSUFFICIENT_WILL; the hero moves by effort steps (below).
- `willCapacityOf` clamps to `KNOWLEDGE_RULES.maxCapacity` (500) after all bonuses.
- `world/travel-types.ts` holds the travel types so that `respawn` and `travel` do not import each other in a cycle.
- D2b: a delve entrance must have `construction.delveProfileId`; DUNGEON travel without it answers `NOT_A_DELVE` before any charge. Stored surface maps get their drawn entrances on read (`installDelveEntrances`, `world/delve-entrances.ts`, idempotent; spots from `content/boards/delve-entrance-spots.ts`). Silesia is five boards (atlas: center, `silesia-north`, `-west`, `-east`, `-south`); touching boards share one edge line (REQ-BOARD-013, `boards/board-seams.ts`: `lintSeam` per atlas pair, `seamArrivalHex` lands straight past the mirrored exit, `landingBehindExit` is the resting spot; the centre has 1-hex N/S gorges and 3-hex W/E passages, rows 7–9); entrances: north on `silesia`, west on `silesia-north`, south on `silesia-south`. A stored STATIC map whose `descriptor.drawingHash` differs from the current drawing is rebuilt on load (B11, REQ-BOARD-012: `rebuildOutdatedDrawing` in `world/refresh-static-drawing.ts`, called by API `loadWorldDocument`). It keeps `mapId` and `worldSeed`, loses local changes, keeps the hero's hex if it is open ground (else the entry hex) and waits while a battle or engagement is open; a descriptor without a hash is never rebuilt. Leaving puts the hero beside the entrance of the record.
- `TravelArrival.removed` lists the level documents that a transition ends (`removedWorlds`): never save them and never list them in `touched`. `leaveLostLevel` frees a delve whose document is gone (`LEVEL_LOST`) and sends the hero to camp.
- `progress` v15: step 14 → 15 deletes `sealedUntil` and unknown level fields (`upcastDelves`). The stored `delves` is stripped from the projection; the client gets `delveEntrances` (`projectDelves`: `status`, `closedUntilDay?`, `recommendedCapacity` per entrance id). The two names differ on purpose: a projection written back as stored state must fail the strict schema.
- API: `world/world-index.ts` is the only reader and writer of `srv-index` (`{ <surface>: mapId, delves: { entranceId: [mapId] } }`). `ensure('cave')` returns the held level, or 404 `NO_WORLD`; nothing but `createDelveWorld` builds a cave for play.

## Delve levels (D3a, 2026-11-25)

- `delves/delve-levels.ts`: `planDelveLevels` rolls the cave count (`deriveStream(seed, 'cave-levels')`) when the delve opens: `entry`, 0..N `cave`, `boss`. A2 pins `recipeVersion` when planning; `buildDelveLevel` adds the `mapId` and emits `DELVE_LEVEL_BUILT`. `openDelve` builds level 0. `currentLevelOf` returns a built level or throws. Old one-level records (`cave` at index 0) still load.
- A2 stores `DelveRecord.generation` with copies of the recipes and parameters per role, the board pipeline version and the selected entry quest. It is server-only. Legacy saves keep their built level descriptors and pin the active settings on the first build of a remaining level. Boss victory uses the boss from the built descriptor, with a profile fallback for older descriptors without the parameter.
- Preserve old pipeline entry points, piece implementations, compatible recipe readers and seed rules when adding a new generation version. `delve-generation.test.ts` compares the v1 output against frozen recipe inputs and board hashes. Dispatch fails explicitly for an unsupported version.
- `delveLevelBoard(profile, kind)` maps each role to the profile's `entryRecipe`, `caveRecipe` or `bossRecipe` and passes its parameters. A3 pipeline v2 reads `delveRoster` in OBJECTS:squads and OBJECTS:delve-treasure. The boss placement in the recipe uses the `boss` param; roster members can choose a different `bossSpot` and one member can have `guardsChest`. Pipeline v1 keeps its original behavior, and the new roster stays out of the client descriptor.
- `DESCEND_DELVE` / `ASCEND_DELVE` (only `travelWorld` issues them) emit `DELVE_LEVEL_ENTERED { from, to }`. `delve-descent` is an ordinary gate (`enter` → `cave`, 2 Will); `cave-exit` is the way up on every level: `upwardCommandAt` answers ASCEND or LEAVE. Both cost 0 Will. A built level keeps its remembered hex, a new one puts the hero beside `cave-exit`. A lost neighbour level frees the delve (`LEVEL_LOST`) and puts the hero beside the entrance. A level change is not a trip.
- GATES:descent puts the way on in a border wall that only a deep room touches (`pieces/outer-wall.ts` is shared with GATES:entry); `hexobject` names the object. OBJECTS:squads takes `squad: { param, default }` and `region`.
- Only the fight with the boss squad drops one tier higher (`tierOfSquad`, `fightDropContext`); the level itself keeps the tier of the profile.
- Projection: an OPEN entrance has `level { number, total }`, and `inside: true` when the hero stands in it; no map id. The answer of a travel never lists in `touched` a world of the location the hero arrives at.
- `BOARD_MODELS` files must be byte-identical to `serializeBoardModel`: a model cannot spread another one. Tests: `delve-world-test-setup.ts` (`inside`, `through`, `rich`), API `standBesideObject`. The `cave` fixture puts the hero on the entry level, which has no chest and no squad.

## Delve watchers (D5a, 2026-11-26)

- `squadWatchRadius` uses the token’s optional `visionRange` override and otherwise the maximum member radius from `BATTLE_CREATURES`. Runtime zones require `watcher: true` on every map. `squadSees` uses hex distance through fog. The generator keeps its conservative spacing for all squad tokens to preserve pinned layouts.
- `OBJECTS:squads` avoids covering gate hexes and any free arrival beside the way up when the recipe enables `CHECKS:zones-clear`. The check rejects invalid boards after placement. Recipes `cave` v3 and `cave-boss` v2 use it. Existing level documents keep their layouts.
- `REQ-DELVE-010` checks 500 seeds per profile for each recipe. `REQ-BOARD-008` counts each squad whose zone the route crosses, once per token. The descent leg still uses the content prices for SCOUT, ATTACK and ENTER.
- For D5b, `projectTileForClient` computes the range before masking unscouted members. `projectSquads` gives revealed tokens with `SquadView.zoneRadius`, and `squadSees` tests zone coverage at any hex.

## Board effects and hidden objects (D6a, 2026-11-26)

- `effects/registry.ts` defines each effect's schema, pure `run` and `tableRule`. `applyEffectsCommand` applies the validated changes in order. Each applied effect emits `EFFECT_APPLIED { effectId, target }`. Targets are board coordinates. `clear-fog` reveals one tile, and `start-battle` uses the existing squad engagement for the named hero.
- `delve-entry` v2 uses `GATES:descent { hidden: true }`. The draft uses the real object for reachability and metrics. Assembly puts it in `tile.hiddenObject` and keeps the stone wall in `tile.hexobject` and the map config. `reveal-object` replaces the cover with the saved object.
- Saves keep `hiddenObject`. World and tile diff projections drop it. With no solid cover, clients receive only `movementBlocked: true`. Normal fog and interaction read the visible object. Existing level documents keep their layout.

## Guarded chests (D7, 2026-11-27)

- `delve-cave` v1 uses `OBJECTS:delve-treasure`. `chestChance` and `guardedChestChance` use separate streams from the level seed across all layout retries. A guarded chest reserves a squad hex and leaves three open hexes. `CHECKS:zones-clear` still protects arrivals and transitions.
- The squad’s `creature.guards` holds the chest id. `start-battle` on the chest engages all linked squads. After victory a successful OPEN grants `delve-key` into the bag alongside ordinary chest loot.
- `delveMapId` binds the inventory item to the level. Gate travel validates that the key is in the bag, charges the existing ENTER price, applies `unlock` and uses the key. Closing a delve removes its keys from the bag and stash, including when the API recovers a missing level. REQ-BOARD-008 includes any detour to open the chest and the guards’ costs.

## Boss and exit portal (D8, 2026-11-27)

- `cave-boss` v3 places a hidden `delve-exit-portal`. Closing a won battle on that level marks the open record only if the engagement included `profile.boss.squad`. The same answer emits `DELVE_BOSS_DEFEATED` and applies `reveal-object` and `clear-fog`; the portal tile is in `tileDiffs`.
- The exit portal uses `WORLD_TRAVEL` and the internal `EXIT_BOSS_DELVE` command. Its free ENTER returns the hero beside the drawn entrance. Ascent retains the victory. The entrance exit or actual Return Scroll travel also closes as `BOSS`, releases the levels and discards their keys.
- Old boss boards load in place. The reader covers the visible legacy portal when the boss remains; a legacy portal with a defeated boss counts as won on departure.

## Delve simulator (D9a, 2026-11-27)

- Import `simulateDelves(profileId, { seeds, seed })` and `DelveSimulation` from `delves/simulate-delves`. The default batch is 500 openings with seed `delve-calibration`. The CLI `pnpm --filter @hexoflat/engine simulate:delves [seeds]` prints the same summary for each profile.
- A3 allows a profile object or id and an explicit `entrance: { surface, hex, campRoute: { surfaceAccess, outsideWill } }`. The simulation uses the drawing id in the entrance seed, the chosen entrance's action price and the local route from the camp access hex. `outsideWill` is the round-trip cost outside that local route. Without an explicit context the simulator uses drawn entrances; a surface without `camping-entrance` routes through its atlas neighbour that has one (`neighbourCampRoute`: exit tile as `surfaceAccess`, the neighbour's walk to and from the camp gate plus one step onto the exit in `outsideWill`).
- Nominal legs take the most expensive arrival’s shortest route. Among equal-length routes, `delve-will-budget.ts` keeps the distinct sets of squads until it can choose the lowest combined SCOUT + ATTACK cost. A locked descent combines the shortest approaches to the chest and routes from the chest hex, charging each squad once across both parts. OPEN accounts for linked guards and lands on the chest hex without a movement ambush.
- The total includes the entrance gate and the clean entry quest and ends at the boss. The novice diagnostic uses the drawn surface route, each possible entry arrival, enough Will to solve the Seeker without errors, and a valid generated trail.
- The proposal rounds P90 of total Will up to 10 and covers the most expensive leg. The proposed `willTarget` rounds the observed bounds outward to 5. `REQ-DELVE-018` checks the accepted `willTarget` on 500 seeds per profile.
- A5 measured calibration and control batches independently. `REQ-DELVE-018` also repeats the batches through the costliest north and south openings. `REQ-BOARD-008` checks each leg separately. The data and approved bounds are in `docs/audits/dungeon-will-calibration-2026-11-29.md`.

## Effort step (D2c-1, 2026-11-25)

- At 0 Will outside the camp a hero moves one hex per correct answer. Rules: `world/effort-world.ts` (`requestEffortStep`, `answerEffortStep`), `effort/issue-challenge.ts`, `effort/effort-state.ts`; table sentence `EFFORT_TABLE_RULES`. Commands `REQUEST_EFFORT_STEP` / `ANSWER_EFFORT_STEP` are map-bound world commands.
- The question is the Hall one (`generateHallQuestion` with `knowledge.history` and its own `recent`). Effort steps read the Hall history and never write it. The seed is a hash of `worldSeed`.
- `progress.effort` is server-only (it holds the answer). `projectProgress` deletes it and adds `effortChallenge` (question only), only while it can be answered: 0 Will, same map, same hero hex. Any new place that sends progress to the client must use the projection.
- `stepWorld` and the effort step share `stepRefusal`, `moveOneHex` and `arriveAt` (`world/world-commands.ts`): fog and watchers have one implementation. An effort step adds `steps`, never `paidSteps`, `WILL_SPENT` or game-day Will.
- A request validates the target without a move; an answer validates it again. A wrong answer is an applied command (the new challenge must be saved).

### First-level puzzles

New delves pin the profile’s `entryPuzzle` settings. The `secret-path` route and its progress are stored on the server world and evaluated by the shared paid and effort movement arrival. Only the current visible numbers are serialized on client tiles. On success the final step applies `reveal-object` and `clear-fog` to the held descent.

A wrong choice after the hints persists the failed route until its final step places a squad with world vision 0. The placement preserves a way back. Leaving through the cave exit or Return Scroll after a wrong guess closes the entrance for the cooldown.
