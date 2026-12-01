# Delve and effort specs

## Delve specs (D2b, 2026-11-25)

`DelveFeature` / `e2e/slow/board/delve.spec.ts`; seams: `BoardExitFeature.verifyWidePassageKeepsTheRow` (`e2e/slow/board/board-seam.spec.ts`; walk to the hex behind a passage first, a route over another passage hex crosses early); the card shows `recommendedCapacity` (110 at (10,3)) through `hexInfoTooltip.verifyNote`. An entry never asks about low Will: `triggerAction()` enters at once. Hooks: `getDelveEntrances()` (public states by entrance id) and `getHeldMapId()` (the server level id, to compare two caves). `prepareKnowledgeWorld(n, 'cave')` opens a real delve at the north entrance; with `silesia` it leaves an open delve OPEN.

D3b covers descent, reload on level 2 with the same map and hex, free ascent to level 1, and exit to `FREE`. `ActiveBoardComponent` checks `delve-level` and `HexInfoTooltipComponent` checks `hex-info-action-cost`. `HexBoardComponent.walkTo` and `walkAdjacentTo` take the route from the server hook `routeToHexOnServer(to, { beside, throughSquads })` (`token-route-hooks.ts`, dev fixture `route-to-hex`: the shortest route on the full server map by the engine rule `canEnter`) and walk it step by step with real board clicks or move commands, so the server checks every step. Never plan a route on the client map: on a static board it has no tokens under fog (S4). `{ throughSquads: true }` also lets the route cross squads. With a `SquadFight` (`DelveFeature.approachPastWatchers`) the Component walks one step at a time and plans again after each: a squad on the next hex (`isSquadAt`) is attacked with the hand and its battle won, a step into a watcher's zone settles the ambush. Delve squads except `archer-watch` do not watch, so a squad in a narrow pass is fought by ATTACK (REQ-DELVE-015, unit check `packages/engine/src/world/world-fixtures-route.test.ts` on secrets `probe-7`, `probe-10`, `probe-11`).

A0 uses `findDelveStep()` before the reload to pick a walkable neighbour outside projected squad zones, including squads under fog. If every walkable neighbour is watched, the Feature settles the ambush after the step and checks the new map and hex before reloading.

REQ-DELVE-012 plays `secret-path` on level 1 after ENTER. `getSecretPathChoices()` returns the client-visible numbers beside the hero. The north profile uses 1, 2, 3 and so on. The Feature walks the numbers with real board clicks and verifies the descent on the same map. The west entrance is on `silesia-north`. The failure scenario picks a wrong visible number after the hints, follows the remaining choices, checks the optional enemy and leaves through the cave exit to CLOSED.

D8 uses the north entrance and follows the generated route. The optional cave level may require opening its guarded chest before descent. The Feature walks through the normal world commands and uses `finishBattle('victory')` for watcher battles, guarded chest encounters and the explicit ATTACK on a passive boss. It verifies the boss portal is absent before victory, then uses the hand to take it and checks the closed entrance.

## Board diagnostics spec (A6b)

Run `E2E_BOARD_DIAGNOSTICS=1 HEXOFLAT_DEV_BOARD_DIAGNOSTICS=1 sh scripts/pre-push-e2e.sh e2e/board/board-diagnostics.spec.ts --workers=2`. The first flag builds the dedicated Playwright frontend with its dev panel. The second enables the dev route on its API. The Feature compares the panel with the actual response for the held board before and after preview regeneration and reload.

## Effort step spec (D2c-2, 2026-11-25)

`EffortStepFeature` / `e2e/board/effort-step.spec.ts`; locators in `EffortStepComponent` (`effort-step` with `data-challenge`, `effort-step-question|answer|submit|cancel`). The test solves the example it reads from the panel, as a player does; no hook tells the answer. The hex comes from the hook `findWorldStep`. A step at 0 Will outside the camp now opens the panel, so a Feature that walks must have Will.
