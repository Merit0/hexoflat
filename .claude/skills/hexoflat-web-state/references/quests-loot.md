# Quest and loot chests

## Loot chest on the client (L2c, 2026-11-13)

- Rules stay on the server. `applyWorldResultAction` (`stores/server-world-actions.ts`) only reads the answer: `result.replayed` -> `host.refetchWorld()` once (`refetchWorldAction` swaps the map and the hero place from `GET /player/world`, no reseed, no battle restore); `CHEST_OPENED` (`services/loot/loot-flight.ts` `chestOpenedOf`) sets `hero.heroCoordinates` to the chest hex and starts the flight BEFORE the tile diffs are marked dirty, so the tiles that receive loot are already hidden.
- Flight state is a module (`services/loot/loot-flight-state.ts`: `lootFlightRequest`, `lootFlying`, `isLootFlightPending`, a safety timer); nothing is in Pinia. `hex-world-map.vue` ANDs `!lootFlying` into the canvas `data-ready` and the e2e `isBoardReady`.
- Refusal texts: `lootRefusalText(events, t)` for `LOOT_REJECTED` in `tool-hex-tile.vue` (action answers) and in `serverTickAction` (a full-bag `TAKE` is refused when the tick finishes it). New reasons are added to `LOOT_REJECT_REASONS`, ui.json (uk + en) and nothing else (`lootLocaleKeys()` registers them).

## One loot parser

- **One parser (CH-P5, 2026-11-15).** `services/loot/loot-flight.ts` `containerOpenedOf(events, toBoard)` is the only reader of `CONTAINER_OPENED` (world and quest pass `axialToOffset`, the battle passes `axialToOffset` too, since T4b-1); `chestOpenedOf`, `gravePlayedOf` and `questChestOpenedOf` are deleted, and `battle-animation-plan.ts` reads `actorId`. A replayed answer still refetches before any parsing; an old event name in a journal is simply not found (tests in `loot-flight.test.ts`, `quest-loot.test.ts`, `server-world-actions.loot.test.ts`).

Treasure Seeker runs are deleted since H-1 (last at `167b9bfa`): the field, run panel, quest route and run transport. The quest board stays in the right panel.
