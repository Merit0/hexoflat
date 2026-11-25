# Quest and loot specs

## Quest specs (QB3, 2026-11-12)

- `e2e/hero/quests.spec.ts` through `QuestBoardFeature` (open = real walk + the hand's Read on the board) and `QuestBoardComponent`; ids `quest-board`, `quest-card-<id>` (`data-state`), `quest-accept|claim|abandon-<id>` (abandon only exists inside the pinned details card: the component clicks `quest-row-<id>` first; the price button of a seeker card is `quest-start-<id>`, `quest-short-<id>` appears in the hover card), `quest-progress-<id>`, `quest-tracked-<id>` (`data-ready`), `quest-message`, `quest-slots`, `quests-tab-mark`. Hooks: `getQuests`, `getOpenQuestBoard`, `setQuests` (progress is set by the fixture; a real CUT needs an axe in the hand). The hero may already stand beside the board at the start, so `moveAdjacentTo` does not move; use `moveAwayFrom` to leave its reach.

## Treasure Seeker e2e (Q6)

- Field state and clicks: `QuestFieldComponent` (`getQuestField` snapshot with `hexes`, `pathHexes`, `chest`; `getQuestHexPoint` gives canvas-relative pixels from the quest camera). A run ends the field at once (stranded, give up), so never poll the path after the last step. After ending a run the quest board panel is still open on the cards, do not walk to the board again (the armed hand blocks the hover). Card I numbers are 1,2,3…; pick hexes by number instead of reimplementing the rule.

## Loot chest specs (L2c, 2026-11-13)

- `e2e/hero/loot-chest.spec.ts` (`@hero`, 5 tests) through `LootChestFeature` and `LootBoardComponent` (`loot-board.component.ts`, on `CampingMapPage.lootBoard`). A full chest is put beside the hero with `placeItemNextToHero('chest')` (the cave one is random to reach) and opened with the real OPEN; loot is read with `getGroundItems` (hex, key, quantity), chests with `getChests` (`full`/`empty`), flights with `isLootFlying`; wait for `data-ready` after the open, never for a timer.
- The hand stays armed after an action and a click on the map is ignored while it is, so press Escape (`putTheHandDown`) before stepping.
- An opened chest offers no OPEN in the ring, so the `CHEST_EMPTY` text is checked through the hook `tryOpenChest` (real command, real text). The placement hook cannot make stacks: the full-bag test takes an axe.

## Seeker chest loot specs (QC2, 2026-11-14)

- `apps/web/src/e2e/test-api.types.ts` (alias `@web-test-api`) must never import `@hexoflat/engine`, not even a type: playwright has no engine dependency, so turbo does not build the engine before its typecheck and CI fails with TS2307 while a local run passes on an old `dist` (2026-11-23). Describe the fields the suite reads as local `Test*` interfaces; `createTestApi` returns `HexoflatTestApi`, so the web typecheck still checks the real projection against them. Check: `npx tsc --noEmit --listFiles | grep -c packages/engine` in `apps/playwright` must print 0.

- Generated quests (phase 5, 2026-11-23). Use `getQuestBoard()` to read the public offer list. Resolve a template to an issued offer before addressing a card, and use its target to drive the run or verify progress. Done counters still use template IDs. The guarded quest fixture can advance a generated count quest that is already accepted and can backdate the saved day to exercise real rollover. The board spec compares the same offers across desktop and touch and plays the pilot through the Book of Will. Run preparation can follow the Silesia approach through normal movement commands via `followQuestApproach`. The world-entry spec walks the approach with the pointer.

- `e2e/hero/quest-seeker-loot.spec.ts` (`@hero`, 4 tests) through `QuestRunFeature` (`verifyHeroOnTheEmptiedChest`, `takeEveryStack`, `takeOneStack`, `stepOffTheChest`, `clickTheChest`, `reloadAndVerifyLootKept`, `verifyNextCardOpen`) and `QuestFieldComponent` (`readBagTotals`, `verifyBagTotals`, `verifyChestEmpty`, `verifyGroundCount`). The loot is random, so the tests read the stacks from `getQuestField().ground` (`hex`, `itemKey`, `quantity`; `chestEmpty`) and check the bag by delta, never by a fixed table.

- Lost treasure (QC2b): `e2e/hero/quest-seeker-lost.spec.ts` through `QuestRunFeature.followAFalseTrailUntilTheTreasureIsLost/verifyTheTreasureIsLost/leaveTheLostMap`; ids `quest-run-lost`, `quest-run-lost-hint`, `quest-leave-map`. The `wrong trail … ambush` test in `quest-seeker.spec.ts` is stale (no chest on a false trail while `ambushEnabled` is off).

## Quest input, entry and transitions

- Shared world/quest tool input (2026-11-15): the `three consecutive complete runs` case in `quest-seeker-loot.spec.ts` keeps one hero, inventory and completion count across three First Trail runs, refilling only Will before each. It opens the chest and takes all loot via real wheel/hover/tool-button input. Run through `scripts/pre-push-e2e.sh` with the dedicated hooks-enabled frontend. A quest panel must not block the quest wheel handler; the world handler is disabled while a run exists.

- World entry (2026-11-15): `QuestWorldEntryFeature` / `QuestEntranceComponent` and `quest-world-entry.spec.ts` verify accept-without-entry, a real Silesia walk, hand OPEN, four quest-mode tabs, camping portal pause and re-entry. `QuestRunFeature.startFirstTrail` uses this world flow. Existing number/price specs temporarily provide Will for the Silesia approach and restore their quest Will before OPEN. Quest reload helpers wait for the quest field, not a `/world/camping` URL. New public geometry: `getQuestField().exit`.

- Map transitions (2026-11-15): `quest-world-entry.spec.ts` exercises three consecutive trail-step/reload/backtrack/camp-portal/camp-reload/re-entry cycles. It compares the full public field snapshot and stable marker coordinates, and checks `/world/treasure-seeker-map`. Backtracking intentionally removes trail progress; nonzero progress persistence is checked by reload before backtracking. Cave gate input is covered by will-economy, enemy ATTACK/battle reload by squad-actions.
