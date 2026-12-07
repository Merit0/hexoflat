# Quest and loot chests

## Loot chest on the client (L2c, 2026-11-13)

- Rules stay on the server. `applyWorldResultAction` (`stores/server-world-actions.ts`) only reads the answer: `result.replayed` -> `host.refetchWorld()` once (`refetchWorldAction` swaps the map and the hero place from `GET /player/world`, no reseed, no battle restore); `CHEST_OPENED` (`services/loot/loot-flight.ts` `chestOpenedOf`) sets `hero.heroCoordinates` to the chest hex and starts the flight BEFORE the tile diffs are marked dirty, so the tiles that receive loot are already hidden.
- Flight state is a module (`services/loot/loot-flight-state.ts`: `lootFlightRequest`, `lootFlying`, `isLootFlightPending`, a safety timer); nothing is in Pinia. `hex-world-map.vue` ANDs `!lootFlying` into the canvas `data-ready` and the e2e `isBoardReady`.
- Refusal texts: `lootRefusalText(events, t)` for `LOOT_REJECTED` in `tool-hex-tile.vue` (action answers) and in `serverTickAction` (a full-bag `TAKE` is refused when the tick finishes it). New reasons are added to `LOOT_REJECT_REASONS`, ui.json (uk + en) and nothing else (`lootLocaleKeys()` registers them).

## Seeker chest loot on the client (QC2, 2026-11-14)

- `runQuestCommand` (`services/quests/quest-run-transport.ts`) applies the progress AND inventory aggregates of every quest answer (the bag changes on `QUEST_PICKUP` and on a chest that sends drops to the bag), starts the shared loot flight on `CHEST_OPENED` (`quest-loot.ts` `questChestOpenedOf`; offset hexes, no conversion) BEFORE `applyQuestRun`, and on a `replayed` answer refetches `GET /player/quest` once and plays nothing.
- `quest-field-model.ts` in the collect phase: seen hexes, free steps (cost 0), `ground` stacks, `chestEmpty`; `resolveFieldClick` gives walking/back actions only; objects are used through the hand tool hex. Refusals go through `questRefusalText` (`loot.reject.*` for the loot reasons not already known to `quest.refusal.*`).

## Treasure Seeker access (2026-11-15)

Board cards accept expeditions into My Quests; there is no remote Enter button. `open-quest-object.ts` dispatches the Silesia map object's hand OPEN to the quest controller. During an active run, the normal hero panel exposes Hero / Inventory / Quest / Events, replacing Path, and loot pickup keeps the Quest tab selected. The shared world tool overlay is hidden. The camping-door action sends `QUEST_PAUSE`, restores the camp world and routes to camp; the server retains the suspended run. Re-enter via the Silesia marker, never by accepting/paying again.

Delve entry (D6b-2): the bound `delve-entry-quest` marker uses the same hand OPEN and Seeker canvas. A terminal answer can supply the held `world` projection. `useQuestRunActions` verifies the location and map against presence, caches the answer and swaps once. Answers without that projection use the normal world refetch. A matching `EFFECT_APPLIED` reveal queues a fade-in for the descent sprite, scoped to the returned map and hex and consumed when the texture is ready.

## One loot parser

- **One parser (CH-P5, 2026-11-15).** `services/loot/loot-flight.ts` `containerOpenedOf(events, toBoard)` is the only reader of `CONTAINER_OPENED` (world and quest pass `axialToOffset`, the battle passes `axialToOffset` too, since T4b-1); `chestOpenedOf`, `gravePlayedOf` and `questChestOpenedOf` are deleted, and `battle-animation-plan.ts` reads `actorId`. A replayed answer still refetches before any parsing; an old event name in a journal is simply not found (tests in `loot-flight.test.ts`, `quest-loot.test.ts`, `server-world-actions.loot.test.ts`).
