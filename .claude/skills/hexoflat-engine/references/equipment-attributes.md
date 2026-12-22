# Each attribute (A01–A10)

## Equipped sight (A01, 2026-11-19)

- `fog` → `HeroStats.fogRadius` is implemented, summed across equipped items and capped at +2. `map/hero-fog.ts` exports `heroFogRadius(sight)` and the one fog entry point `revealHeroSight(map, center, sight)` (S4): `sight: HeroSight = { equip }` is required, so no caller can forget equipment (B8); there is no radius parameter. Tests use `NO_GEAR` / `fogInventory(n)` from `map/hero-fog-test-setup.ts`.
- `revealHeroSight` reveals all existing tiles within hex distance. No line of sight or terrain filtering is added. Sparse-map holes are skipped; explored tiles are never hidden again. The returned coordinates include all tiles in range, including already explored tiles, as before.
- Server callers: `stepWorld`, `travelWorld`, `enterPortalWorld`. Chest opening is off since B-1.
- Map fog is already serialized and included in tileDiffs. Do not persist derived sight stats or add a migration. Equipment changes take effect at the next reveal; explored fog is permanent.
- `fog` remains `onlyTypes: ['helm']`. A01 does not enable clothing types or add sprites. Standalone generator tests can roll helmets through `EQUIPMENT_TYPES`; the live factory cannot until the type-enabling work is done.
- Coverage: `map/hero-fog.test.ts` (EA-12/EA-16), `world/equipment-fog.test.ts` (actual readers, tileDiffs, save/reload), `fog-service.test.ts` characterization. Browser regression: `sh scripts/pre-push-e2e.sh e2e/board/dungeon-fog.spec.ts`. Only `heart` and `fog` are now implemented; extend stat-reader contracts as attributes are enabled.

## Equipment Will (A02, 2026-11-19)

- `will` → `HeroStats.maxWill` is implemented. Sum equipped contributions plus ring/amulet `base.will`, no total cap (Oleh, 2026-11-19), `itemMax` 40 per item, then add the base 50 using `willCapacityOf`. Jewelry generation stays disabled until the type-enabling/slot/sprite decisions.
- `knowledge/equipment-will.ts`: `syncEquipmentWill(knowledge, stats)` returns the same state when capacity matches, otherwise a clone with revision +1. Raising capacity does not grant Will, including for a full hero. Lowering spends only excess current Will through `spendWill(..., 'equipment', 'equipment-capacity')`; never retain the excess for later re-equip. Skills, history and sessions remain intact.
- Events: `WILL_CAPACITY_CHANGED { heroId, previousCapacity, capacity, balanceAfter, revision }`, optional `WILL_SPENT` with reason `equipment`. No refill event on equipment changes. Existing progress knowledge projection supplies client capacity and balance. No separate client calculation or schema migration.
- Readers: `executePlayerCommand` after accepted inventory changes (including swaps/sales/dev fixture), `battleWorld.finish` after battle inventory changes. Do not let `set-hands` or battle-close consumption bypass capacity synchronization. Failed player commands do not synchronize.
- Coverage: `aggregates/equipment-will.test.ts` characterizes W0 and checks no refill/clamp/re-equip/save; `knowledge/equipment-will.test.ts` checks EA-15 cap/bases, EA-16 generator/deprecated/reader; the server battle hands test checks removal of Will gear. E2E: `e2e/hero/equipment-will.spec.ts`. Only `heart`, `will`, `fog` are implemented now.

### Will generation correction — 2026-11-19

Актуальне рішення Олега після A02: `will` доступний усім групам спорядження, вага 35 для кожної. Діапазон +1…(10 × рівень джерела), step 1: tier 1 +1…10, tier 2 +1…20, tier 3 +1…30, tier 4 +1…40. Кількість і вибір атрибутів лишаються випадковими. Загальну межу +10 прибрано: місткість = база 50 + сума бонусів усіх надітих предметів і баз прикрас. Підвищення не поповнює Волю, зниження обрізає надлишок. Рівень походить із token source mapTier, а не з поточної локації героя; генератор зараз підтримує tiers 1–4. Прикраси залишаються disabled. Це замінює jewelry-only pool, стару межу +10 та попереднє уточнення про однаковий діапазон на всіх tiers. Збережені токени не переролюються.

## Equipment Deft Hands (A03, 2026-11-19)

`deft-hands` is implemented, only generated for gloves (still disabled). `inventory/use-price.ts` exports pure `usePriceFor(item, stats)`: a positive item use price is reduced by `HeroStats.useWillDiscount`, at least 1; a non-usable item returns 0. The equipment stat sums and caps the discount at 2. `battle/items.useItem` resolves current hands/non-hand equipment before consuming the potion; events record the actual cost. The battle bot, hand price/disabled state and tool-hex preview use the same engine function. Bag attributes do not contribute. No existing world-map path charges `item.usePrice`: healing objects are separate USE actions; portal cost stays independent (D-EA12). No schema/version changes. Tests: battle `deft-hands.test.ts` (characterization first, discounts/cap/minimum/refusal/immutability, registry generation/deprecated, saved battle); E2E `combat/equipment-use.spec.ts` covers bag vs equipped discounts 1/2 through real inventory drag, battle controls, actual healing/consumption and Will spending. Legacy shield fixture retains owned `deft-hands` while glove generation stays disabled.

### A03 E2E extension and token replacement (2026-11-19)

`equipment-use.spec.ts` now covers insufficient Will (disabled USE, unchanged health/balance/potion after reload), removing discount gear (price returns to 3), and replacing a −1 token with −2 of the same type (price 2→1, then reload/use). `getInventoryItemIdByTokenId` is a read-only E2E hook to select the exact spare item, never an arbitrary same-type token.

The replacement scenario exposed a real defect: inventory/battle hand comparison used keys alone. `HandKeys.tokenIds?` carries the prospective weapon/shield token identities; `set-hands.tokenIds?` carries right/left ids to the engine, which validates ownership/key and distinct ids before spending swap Will. Same-type token changes now count as hand changes, select the exact bag item and synchronize authoritative inventory by token id. `HANDS_SET` records requested ids when supplied. Legacy key-only commands remain valid; no snapshot/version migration. Regression tests: `equipment-tokens.test.ts` (same-type replacement + unowned token refusal), `inventory-moves.test.ts` (same-type replacement reaches the gate before mutation).

Gate return placement (2026-11-19): `findEntryHex` accepts optional `fromLocation`; gate travel supplies the origin so arrival prefers a reciprocal WORLD ENTER gate (cave exit → cave entrance on Silesia). Falls back to the registered entry/board exit when missing. Keep border crossing/portal/respawn semantics independent. Regression: `world/travel.test.ts`, five seeds plus browser dungeon-exit cycles.

## Smart Step (A04, 2026-11-20)

`stepCost(ctx, step?)` and `travelStepBudget(steps, will, ctx, step?)` share `StepWillContext { paidSteps, stepFreeEvery }`; the budget is an affordable prefix, including a free step at zero Will. N is `resolveHeroStats`'s smallest equipped positive interval; 0 means absent. Server `executeProgressCommand` gets inventory as its fourth argument, never takes N/counter from payload; both `stepWorld` and `executePlayerCommand` supply it. KNOWLEDGE dependencies keep inventory/progress lock order; `playerCommandAggregate` keeps progress as its revision/envelope target (also used by the API and fake server). Progress schema v11 upcaster 10→11 adds paidSteps=0. Increment it only after successful paid-zone steps, including waived steps and steps without gear; never camp/refusals. Do not derive it from old `steps`, reset on swaps/travel, or reuse it for battle/quest movement. Boots remain disabled, tier profiles N=5 / 4…5 / 3…5 / 2…5 (Oleh correction, 2026-11-21); owned N=1 and deprecated attributes still resolve. EA-11 covers engine, real PostgreSQL and browser.

## Wisdom (A05, 2026-11-20)

`wisdom` → `answerWillReward` (sum, cap 5) is implemented; old unused mathTimerSec reserve removed. Source tiers raise only the roll ceiling: 1 / 1…2 / 1…3 / 1…4, no new tier and no rerolls. Amulet stays disabled. KNOWLEDGE gets the bonus from trusted inventory and adds it to base Hall rewards. BattleWorld.record calls grantEquipmentTaskWill on accepted TASK_RESOLVED for the owning hero only; it restores knowledge.current (not turnWill), emits WILL_GRANTED source task and advances knowledge.revision only when Will was actually granted. Wrong/late/foreign/repeated answers do not pay, capacity clamps grants. Optional HallSession.lastFast carries speed independently of amount; never infer speed from lastAward. Old saved sessions may omit it. A06 is merged into A05; next is A07 Trade. Dev-only saw-task fixture calls real issueTask with the server time; ordinary projections still hide the answer.

Wisdom rename: canonical wisdom, reward stat/cap 5. The legacy `focus` definition is deleted (2026-11-23). The obsolete Hall-only wisdom effect and hallWillReward reserve are removed. A06 is merged into A05, not another attribute to implement.

Focus is deferred to A16, the last attribute after A07–A15, before the final generator audit (user decision, 2026-11-20). Its future mechanic and key are undecided. Next remains A07 Trade.

Current attribute scope (user correction, 2026-11-20): weapons, shields, armor, boots, gloves and helmets only. Defer attributes exclusive to other types until their items are added to the game. A07 Trade waits for rings; its uncommitted work was removed. Keep completed Wisdom and owned-token compatibility. This overrides “next A07” and does not enable disabled types.

## Yield (A08, 2026-11-20)

User includes axe/pickaxe in scope. Yield requires TOOL capability; plain swords/shields never roll it, and factory overrides must obey the same gate. `yield` → item-scoped harvestBonus, sum/cap 2, profiles +1 / +1 / +1…2 / +1…2. `resolveItemStats` resolves only the acting item's implemented item attributes (deprecated owned tokens retained); `stat-values.ts` shares aggregation/caps with the hero resolver. Do not sum other equipped tools or bag items.

CUT and MINE are off until the resource group returns (last at 63ddafa2), so nothing reads harvestBonus in the world now.

## Trophy (A09, 2026-11-20)

`trophyBonusFor(attacker, weapon)` reads item-scoped graveLootBonus (cap 2) only for hero attacks. Pass it into applyDamage for direct and sweep hits; only lethal enemy damage records the optional trophyBonus. Do not sum bag/other-hand attributes or inspect gear again at loot time. collect groups corpses in death order and aligns optional grave.trophyBonuses with grave.tables, preserving different bonuses on one hex.

`createGraveContainer` owns both eager and legacy lazy grave rolls: ordinary createContainer first, then N weighted draws per table (no guaranteed duplicates) in a separate server-secret stream and trophy token namespace. Never shift base RNG/token ids or expose unopened grave contents in projection. Zero bonuses return the original container unchanged. Optional creature/grave fields need no content version bump. Tests: battle/equipment-trophy, generator/trophy-generation, API equipment-trophy.integration; existing loot-economy assertions remain unchanged. Next A10 Block; A07 waits for rings.

## Shield healing (2026-11-21)

User defers thorns (keep unimplemented) and requests heal-on-block before A10. The new attribute is item-scoped healOnBlock, shield-only, cap 4 half-hearts; tier profiles 1 / 1…2 / 1…3 / 1…4, weight 20. `healBlockedStrike` runs in reaction.resolveAt after damage, once per actual positive blocked strike on a living hero. Only held shields contribute; sum at most 4 and clamp to maxHp. Emit CREATURE_HEALED for the actual positive gain. Do not reward shield placement, TAKE HIT, a missed block, or recalculate healing at reload. battleWorld already writes hp to progress.health. No save/content/generator bump. A10's block capacity/defense migration remains separate. Tests: battle/heal-on-block, generator/heal-on-block-generation, API heal-on-block.integration.

## Block sides (A10 partial, 2026-11-21)

`shield` -> hero blockSides is implemented, shield-only for generation, cap 6. Base uses type.block.sides, including tokenless shields; attributes retain owned/deprecated compatibility. battle/shield-stats.ts supplies itemShieldBase, itemShieldSides, battleShieldSides. Defend clamps to rules.maxShieldSides and requires a shield in hand. Native enemy shields use catalogue block.sides. BattleItem has no shieldCapacity field (T8-1): an item without equipment or catalogue block content has 0 sides; never add the field back. Update every card/tool/threat reader through these functions, never sum old fields. Heal-on-block uses itemShieldBase. FullStrikeBlock remains unchanged; partial damage absorption and shield strike metadata are outside this connection and still pending A10. Tests: equipment-block, block-generation, API equipment-block.integration.

Block scaling correction (Oleh, 2026-11-21): shield base remains 1. Optional `shield` attribute rolls +1…sourceTier (tiers 1–4, step 1), so one shield reaches 5 sides and the total cap remains 6. Higher tiers raise only the ceiling; owned tokens never reroll. Factory overrides obey the same tier ceiling.

Weapon crit (2026-11-21): `crit-chance` / `crit-dmg` are item-scoped and read only for the actual striking weapon. Chance tiers 2 / 2…4 / 2…6 / 2…10%, cap 10; no hero/enemy crit connection. Default critical ×2. Damage attribute is a full multiplier, max aggregate/cap 5, tiers 2–4 ×3 / ×3…4 / ×3…5, absent on tier 1. Multiply before the existing full block; direct and swept hits keep separate seeded streams and record actual results. `multiplier` is a display format, not half-hearts. Generator expansion is stopped per Oleh: remaining attributes deferred, only audited fixes. Factory and validator use a profile snapshot; generator profile snapshots freeze nested entries/weights/counts. Factory content validates profile keys/groups/caps at construction. Damage-only rolls are intended since the hero base crit chance (2026-11-23).

Heart range correction (Oleh, 2026-11-21): optional heart bonus is +½…tier whole hearts (tiers 1–4), step ½ heart. Profiles use half-heart units [1,2]/[1,4]/[1,6]/[1,8], step 1. Higher difficulty raises only the maximum; lower rolls stay possible. Total equipment cap remains +5 hearts; owned tokens never reroll.

Battle fixture turn reset (2026-11-21): `clearTurnState` in `battle/battle-fixtures.ts` clears `task` along with reaction/pending/undo when assigning a fresh hero or enemy turn. It is dev-only fixture behavior, not a change to production task resolution. Regression cases start with a real `saw-task`, assign each turn kind, and verify no task remains and the source stays unchanged; `saw-task` still issues a new real task after resetting the turn.
