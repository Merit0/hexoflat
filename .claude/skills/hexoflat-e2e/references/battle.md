# Battle specs

> **Deleted in B-1 (2026-12-22).** All battle code, web and engine (`src/battle/`, `WORLD_BATTLE`, `WORLD_PORTAL_FLEE`, battle tab, battle board, fixtures, tests), last exists at `f1593dbf`. Restore with the squads group on Placement + Croupier. The `combat` group, its specs, features, components and battle hooks are gone too. The rest of this file describes that revision.

## Battle specs (2026-11-02)

- A defender with no shield in hand takes a strike at once, with no block window (`strikeAndReact`). A spec that waits for the block window must start with `startBattleNextToTheSquad({ withShield: true })`.
- With a foe adjacent or selected, the wheel opens the tool hex ON that foe's hex, and its Attack button covers the canvas there. `BattleTabComponent.hoverBoardPoint` therefore skips the hover when the tool hex already covers the point; do not add `force: true` hovers.
- `giveHeroTheTurn` / `giveEnemyTheTurn` also clear `battle.wounds`, because an unshielded hero is wounded by the first enemy turn before the hook runs.
- Run a subset with `sh scripts/pre-push-e2e.sh e2e/combat/battle-flow.spec.ts -g "<title part>"`; the log of a failing run names the spec and `test-results/**/error-context.md` has the message.

## Battle collection specs (L3b, 2026-11-14)

- `e2e/combat/battle-collect.spec.ts` (`@combat`, 3 tests) through `BattleCollectFeature` (`winTheBattle` = real battle + `finishBattle('victory')`, `lookThroughEveryGrave`, `pickUpEverythingLyingAround`, `verifyLeavingAsksOnceWhileLootRemains`, reload) and `BattleCollectComponent` (on `CampingMapPage.battleCollect`). State comes from `getBattleCollect()` (`collecting`, `lootLeft`, `heroHex`, graves and items with `standHexes` = free neighbours computed by the engine, never a seed or a table; `heroFreeHexes` and item `besideHero` (T6b-4): a grave may drop loot on the entry hex, so a hero on a grave can be boxed in, and `lookThrough` first takes a common item beside him); the hero is walked next to a target by clicking a `standHex`, then the wheel opens the hand tool hex, which sits on the adjacent grave/item by itself; the eye is read from `aria-label` (`Read`/`Читати`) because the button is an icon.
- The tool hex covers its own target hex, so hovering that hex is skipped (same rule as `BattleTabComponent.hoverBoardPoint`).
- Ids: `battle-leave-warning`, `battle-leave-confirm`, `battle-leave-cancel` (the plain `battle-leave` button is hidden while the warning shows).
- The first look-through in a fresh test was flaky once (passed on retry); wait for `waitForBoardStill` before clicking.

- Quest board (2026-11-14): the filter chips are gone (no `quest-filter-*`); `quest-slots` is the «Quests taken» bar; the details card's `quest-abandon-<id>` button reads «Return» and the active row's `quest-progress-<id>` shows «Return» while hovered, so read progress text with the mouse away from it; the quest tracker hex has `quest-tracker*` testids; rows drag between sections (`quest-group-active|available`, ghost `quest-drag-ghost`), not covered by e2e yet.
- Quest details: `QuestBoardComponent.verifyRule(questId, phrases)` hovers the row and reads `quest-details-<id>-rule` (replaced `verifyChips`, there are no `quest-chips-*` any more); the take price has `quest-price-<id>` and the class `is-short` while Will is too low.
