# Quests and game day

## Hero game day (quest generator phase 1, 2026-11-23)

- `game-day/game-day.ts` folds the confirmed command result with its prior progress and one trusted server timestamp. `content/game-day.content.ts` validates the one threshold (D2a, Q1): a day ends only after 500 spent Will. The API calls the rule in Player and World after replay, revision and rejection checks. `progress.day` is additive and initializes from the first applied command. A previously reached threshold produces one `GAME_DAY_STARTED` (reasons `first-action`, `will-spent`; UTC midnight, quests and cave trips no longer end a day, their counters stay), then the current result contributes to the new day.
- Count every `WILL_SPENT` of the hero, any reason (`WILL_SPEND_REASONS`). A new day also frees due CLOSED delves (`DELVE_FREED`). Count a cave trip when the world transition increments `progress.trips` and targets cave. Claim counts once. Reload, replay and guarded fixtures retain the counters.

## Generated quest offers (quest generator phase 2, 2026-11-23)

- `quests/quest-generation.content.ts` defines profiles by template and pairs each target with a localized title. Register its UI keys through `generatedQuestLocaleKeys`. `validateContent` checks the original catalogue before indexing and validates generation profiles, reward bounds and Seeker parameters.
- `generateQuestOffers` plans additions with the trusted hero seed, day, issue serial, requested count and reachable location origins. Set the requested count from the issuance policy, then save the returned offers and issue count in the same authoritative command. The engine filters requirements and one-time completions, caps occupancy at seven and favors diverse categories and recent alternatives.
- Keep `offer.id` as the instance identity and `offer.definition.id` as the template identity. `questDefinitionFor` reads a stored offer or falls back to the legacy static ID. `progress.quests.offers` is additive. A generated reward can contain the exact minted base token, including its price and origin. Quest board commands and Claim integration are phase 3.

## Quest board lifecycle (quest generator phase 3, 2026-11-23)

- `QUEST_BOARD_SYNC` and `QUEST_BOARD_REFRESH` target the progress revision and require camp-board proximity. Sync activates generated offers for that hero. Before sync, legacy acceptance still works. The authoritative `progress.quests.board` keeps the day, issued count and successful refreshes. `progress.questBoard` is the curated client projection with the current refresh price.
- Refresh quotes the day and price; the engine checks both against the effective day. It plans a new list before charging, retains accepted offers and spends Will only for a changed full replacement. The rollover preserves active offers across days and drops expired offers without refunding their issuance. A completion fills a free slot unless the resulting day met a rollover threshold.
- Accept, Claim and world entrances resolve instance IDs through `questDefinitionFor`. Count events for generated offers use the authoritative action location as well as dimension. Quest completions update `done` by template ID. Claim grants the stored reward token and retires the offer in the same transaction.

## Quest content pilot (quest generator phase 5, 2026-11-23)

- Add a quest for an existing objective in `quests.content.ts`, pair it with a generation profile in `quest-generation.content.ts`, and localize its authored and generated UI keys in both locales. `camp-lectern` reuses `HALL_ANSWERED` and unlocks after Scholar.
- Generator v2 prefers an unrepresented template within the least-used eligible category before falling back to additional variants. Before choosing a variant it prefers a goal the hero did not just see. Persisted offers still use the definition and reward recorded when issued.

## Quest board core (`src/quests/`, QB1 of `docs/quest-board/more-detailed-treasure-seeker-plan.md`, 2026-11-12)

- (2026-11-14) `validateContent` runs `questContentFailures(Object.values(ALL_QUESTS))` and `seekerCardFailures()`, so a bad quest or Seeker card fails the content check, not only its own test. `describeQuest(quest).unitKey` is the one place for a quest's unit i18n key (`quest.unit.steps` exists for expeditions). The objective union is still closed (`ObjectiveSchema`, two kinds: `count`, `expedition`); adding a kind needs the schema, `OBJECTIVES` and `categoryOf` today, see `docs/quest-board/QUEST-BOARD-AUDIT.md` (B1).

- `QuestDefinition` (`quest-definition.ts`): `repeat` once|repeatable, `requires` (`questDone`), `accept` Cost (free | will | item), `objective`, `rewards` (item | will), `turnIn` board|auto, `maxSellValue`, `tableRule`; keys are `quest.<id>.name|desc|table`. Shared `Cost`/`Requirement`/`Reward` did not exist, they live here. `QUEST_SLOTS` is content (`base 1, max 3, extraCost [5, 10]`).
- `OBJECTIVES` (`objectives.ts`) is the only code per objective kind: `{ onEvent, isComplete, describe }`; every helper takes an optional registry so a test adds a kind without touching quest code. `count` = `{ event, where?, amountFrom?, target, unitKey }`: `where` compares payload fields by equality, `amountFrom` adds a numeric payload field instead of 1, progress is capped at `target`. `expedition` is schema + a stub handler until Q3.
- State is `progress.quests = { active: { questId, progress, state: 'active' | 'ready' }[], done: Record<id, times> }` (`quest-log-state.ts`, progress v8). Rules are pure plans in `quest-log.ts` returning a new `ProgressState` + `InventoryState` + events or a `QUEST_REJECTED` refusal: `planAccept` (order: unknown, `NOT_AT_BOARD`, already active, requirements/once-done, slots, Will incl. surcharge, item price), `planAbandon` (anywhere, no refund), `planClaim` (items through `grantToDraft` source `reward`, Will through `grantWill` source `quest`; a full bag is `BAG_FULL` and changes nothing), `applyQuestEvents(progress, events, catalogue, registry?)` (active quests only, one `QUEST_READY` per quest), `questBoardState`, `slotSurcharge(active, slots, freeSlots)` (the skill extension point). `atBoard` is a parameter, the server will derive it from `standsNextToCampObject(presence, 'quest-board')` in QB2.
- Events quests listen to: `RESOURCE_HARVESTED { action: 'CUT'|'MINE', hexobjectKey, dimension, outcome, … }` (one event for each successful harvest, from `harvestTarget`; `where` names `action` and `hexobjectKey`, the outcome does not matter, and TAKE or ENTER do not count), `HALL_ANSWERED { heroId, correct }` (Book of Will `answerHall`), `BATTLE_CLOSED { outcome, kills }`. A new quest on an existing event is data only; a quest on a new event needs that event emitted first.
- `questContentFailures` enforces R-Q-12: a repeatable quest with a reward must carry `maxSellValue` and the reward's sell value (`sellUnitPrice(TRADERS.ilva, key) × amount`, coins at face value, Will 0) must not exceed it.

- **Quest commands (QB2).** `QUEST_ACCEPT|ABANDON|CLAIM` are player commands (`aggregates/apply-quest-command.ts`, context `serverQuestContext` = beside `quest-board`). Any new progress-changing server path must pass its events through `foldQuestEvents` (`quests/quest-hook.ts`) or quests will not count them; `executePlayerCommand` and `world.service.ts` already do.

## Treasure Seeker (deleted run)

Treasure Seeker runs are deleted since H-1 (last at `167b9bfa`): the run document, board, commands, chest, number sequences and world entrances. The quest board, offers and `quests/seeker-content.ts` (card prices, requirements and texts) stay. The run returns on `Placement` + `Croupier`, with its exploration in `BoardExplorer`.

Portal arrival: `WORLD_INTERACT { toolId, targetId, action: 'ENTER' }` takes the hero through a portal to a free cell beside the portal back (`token-interaction/enter-portal.ts`); it never restores the hero's last exploration/quest-marker position. Without a portal back or a free cell it refuses with `NO_PORTAL_BACK` or `NO_ARRIVAL`. Board-edge crossings keep their arrival-side rule. Regression: `packages/engine/src/token-interaction/enter-portal.test.ts`.
