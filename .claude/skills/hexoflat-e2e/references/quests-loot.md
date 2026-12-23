# Quest and loot specs

## Quest specs (QB3, 2026-11-12)

- `e2e/hero/quests.spec.ts` through `QuestBoardFeature` (open = real walk + the hand's Read on the board) and `QuestBoardComponent`; ids `quest-board`, `quest-card-<id>` (`data-state`), `quest-accept|claim|abandon-<id>` (abandon only exists inside the pinned details card: the component clicks `quest-row-<id>` first; the price button of a seeker card is `quest-start-<id>`, `quest-short-<id>` appears in the hover card), `quest-progress-<id>`, `quest-tracked-<id>` (`data-ready`), `quest-message`, `quest-slots`, `quests-tab-mark`. Hooks: `getQuests`, `getOpenQuestBoard`, `setQuests` (progress is set by the fixture; a real CUT needs an axe in the hand). The hero may already stand beside the board at the start, so `moveAdjacentTo` does not move; use `moveAwayFrom` to leave its reach.

## Loot chest specs (L2c, 2026-11-13)

- `e2e/hero/loot-chest.spec.ts` (`@hero`, 5 tests) through `LootChestFeature` and `LootBoardComponent` (`loot-board.component.ts`, on `CampingMapPage.lootBoard`). A full chest is put beside the hero with `placeItemNextToHero('chest')` (the cave one is random to reach) and opened with the real OPEN; loot is read with `getGroundItems` (hex, key, quantity), chests with `getChests` (`full`/`empty`), flights with `isLootFlying`; wait for `data-ready` after the open, never for a timer.
- The hand stays armed after an action and a click on the map is ignored while it is, so press Escape (`putTheHandDown`) before stepping.
- An opened chest offers no OPEN in the ring, so the `CHEST_EMPTY` text is checked through the hook `tryOpenChest` (real command, real text). The placement hook cannot make stacks: the full-bag test takes an axe.

## Shared rules

- `apps/web/src/e2e/test-api.types.ts` (alias `@web-test-api`) must never import `@hexoflat/engine`, not even a type: playwright has no engine dependency, so turbo does not build the engine before its typecheck and CI fails with TS2307 while a local run passes on an old `dist` (2026-11-23). Describe the fields the suite reads as local `Test*` interfaces; `createTestApi` returns `HexoflatTestApi`, so the web typecheck still checks the real projection against them. Check: `npx tsc --noEmit --listFiles | grep -c packages/engine` in `apps/playwright` must print 0.

- Generated quests (phase 5, 2026-11-23). Use `getQuestBoard()` to read the public offer list. Resolve a template to an issued offer before addressing a card, and use its target to drive the run or verify progress. Done counters still use template IDs. The guarded quest fixture can advance a generated count quest that is already accepted and can backdate the saved day to exercise real rollover. The board spec compares the same offers across desktop and touch and plays the pilot through the Book of Will. Run preparation can follow the Silesia approach through normal movement commands via `followQuestApproach`. The world-entry spec walks the approach with the pointer.

Treasure Seeker runs are deleted since H-1 (last at `167b9bfa`): its specs, `QuestRunFeature`, `QuestFieldComponent` and `QuestWorldEntryFeature` are gone. `e2e/hero/quest-seeker.spec.ts` covers only the cards on the quest board.
