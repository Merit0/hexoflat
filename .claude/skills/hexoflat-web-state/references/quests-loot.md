# Quest and loot chests

## Loot chest on the client (L2c, 2026-11-13)

- Rules stay on the server. `applyWorldResultAction` (`stores/server-world-actions.ts`) only reads the answer: `result.replayed` -> `host.refetchWorld()` once (`refetchWorldAction` swaps the map and the hero place from `GET /player/world`, no reseed, no battle restore).
- Loot flight and the `CONTAINER_OPENED` web parser are deleted in H-2 (last at `04f48d0b`); they return with the loot token group.
- Refusal texts: `lootRefusalText(events, t)` for `LOOT_REJECTED` in `tool-hex-tile.vue` (action answers) and in `serverTickAction` (a full-bag `TAKE` is refused when the tick finishes it). New reasons are added to `LOOT_REJECT_REASONS`, ui.json (uk + en) and nothing else (`lootLocaleKeys()` registers them).

Treasure Seeker runs are deleted since H-1 (last at `167b9bfa`): the field, run panel, quest route and run transport. The quest board stays in the right panel.
