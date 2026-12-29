# Tokens, dimensions, equipment

## Dimension presentation (D5, 2026-11-22)

Use engine ownership (`itemDimensionOf`, token.dimension or authored location/quest/battle-object dimension), never the hero's current map or item family guessed from a generic key. `components/gui/dimension-label.vue` is the shared English/Ukrainian label for the battle panel and the quest run panel. No tooltip or details card (item tooltip, map/battle hover card, quest details) shows a dimension, a source tier or the same text twice (Oleh, 2026-11-24): the item tooltip has no capability chips and no type label on gear; `item-tooltip.vue` hides the kind and tier lines, and the strike line when the Damage headline shows it (a `multiplier` headline is drawn as damage); the data stays in the engine content and in the view models (`dimension`, `capabilities`, `headline`, `stats`, `kind`, `actions`), only the components hide it; token hearts appear only as the attribute row; `DimensionLabel` stays only in `battle-tab.vue` and `quest-run-panel.vue`; `withToken` still carries the token dimension in the view. Optional wire metadata from older projections stays absent until known; do not invent an Earth fallback. The hero details header shows only the hero name, the location name, and Will; never show the location dimension, `hero.origin` or the scout rank there (the rank is on the Scout card) (Oleh, 2026-11-24).

Quest ground projections retain complete normalized tokens. Carry that token through QuestFieldStack and questHoverObject into the ordinary hex-info builder; battle ground hover does the same. Do not rebuild a generic tokenless sword for display when the server supplied an owned variant. Rarity helpers prioritize the token. UI only presents ownership; sharing/generation/travel eligibility remains in engine rules.

## Item tokens in the web (LG5c, 2026-11-18)

- The inventory/stash projection keeps `token` on token cells (`inventory-store-io.ts` `slim()`); local grants mint with `inventorySession.heroId`, so the local token equals the server one and price previews use `token.price`.
- One look for every item: `render/token-look.ts` `itemLook({ key, token? })` gives `{ sprite, light }` (token: manifest sprite by `token.sprite` or `SPRITE_MANIFEST.placeholder`, light from `lightTone`; stack: prototype `spritePath` + rarity frame), `itemRarityTone` for `data-light`/colours. Never read `getPrototype(key).spritePath` or a rarity frame for an item in a component again.
- One text for every item: `services/tokens/token-text.ts` `tokenName(token, locale)`, `tokenDescription(token, locale)` (lines), `itemTitle(item, locale)` (token name or translated meta title). Pass `locale.value` from `useI18n()` inside a `computed`, so a language switch re-renders with no reload.
- The tooltip view is `InventoryTooltipView` = engine view + `token?` (`withToken` in `composables/use-item-tooltip.ts` sets rarity, tone and hearts from the token); `item-tooltip.vue` renders the token lines as `item-tooltip-line`. The hex hover card (`build-hex-info.ts`) and the tiles layer read `hexobject.token` the same way.
- Prices in tests: never a constant for gear; use `priceOf(entry)` / `sellPriceOf(trader, entry)` (D4 prices are rolled). Test tokens: `test-support/token-fixtures.ts` (`baseTestToken`, `uniqueTestToken`, `tokenItem`).
- **Attribute rows (EA3, 2026-11-19).** New tokens store no attribute lines; `tokenAttributeRows(token, locale)` (`token-text.ts`, engine `formatTokenAttributes`) gives `{ key, label, icon, value }` at render time. `item-tooltip.vue` draws them as `item-tooltip-attribute` (`tip__line` + `tip__stat` + `ICON_PATHS[icon]`) after the description lines; `build-hex-info.ts` appends `label value` to the description; the card does not show them. Rows come only from `token.attributes`; the baked `content.tokens.attr.*` keys were removed in T8-2. `tokenDictionary(locale)` merges the adjective forms from engine content (`withAdjectiveTexts`), because adjective texts are not in `content.json`. Tests: `item-tooltip-attributes.test.ts` (EA-13), `item-tooltip-token.test.ts`.

## Equipment health projection (EA4, 2026-11-19)

Equipment hearts are calculated by engine `resolveHeroStats` inside the server command pipeline. Web consumes `progress.health` (`current`, `bonus`, `debt`) through `applyProgress` and `heroStore.loadKnowledge`/`bindHealthListener`, including the initial cached session value. Do not derive hero health from optimistic equipment changes. `useEquipmentHealthSync` and `heroStore.setMaxHealthBonus` were removed. Item-tooltip heart helpers remain display-only. Coverage: `services/inventory/health-projection.test.ts` and `composables/use-hero-details-hearts.test.ts`; browser regression: `shield-max-health.spec.ts`.

A03 (2026-11-19): battle-hero-card and battle-tool-hex derive consumable prices from engine `usePriceFor(item, battleHeroStats(self))`, including disabled/insufficient-Will checks. Do not subtract equipment discounts in client state.

### A03 E2E extension and token replacement (2026-11-19)

`equipment-use.spec.ts` now covers insufficient Will (disabled USE, unchanged health/balance/potion after reload), removing discount gear (price returns to 3), and replacing a −1 token with −2 of the same type (price 2→1, then reload/use). `getInventoryItemIdByTokenId` is a read-only E2E hook to select the exact spare item, never an arbitrary same-type token.

The replacement scenario exposed a real defect: inventory/battle hand comparison used keys alone. `HandKeys.tokenIds?` carries the prospective weapon/shield token identities; `set-hands.tokenIds?` carries right/left ids to the engine, which validates ownership/key and distinct ids before spending swap Will. Same-type token changes now count as hand changes, select the exact bag item and synchronize authoritative inventory by token id. `HANDS_SET` records requested ids when supplied. Legacy key-only commands remain valid; no snapshot/version migration. Regression tests: `equipment-tokens.test.ts` (same-type replacement + unowned token refusal), `inventory-moves.test.ts` (same-type replacement reaches the gate before mutation).

Victory tool activation (2026-11-19): Inventory default-hand USE is allowed when `collectHero` reports an owned collecting hero, routed to `activateBattleHand`. Unsupported non-hand battle tools and hand USE during a live fight remain blocked. Regression lives in `equip-token-position.test.ts`; do not activate the background world tool on the battle field.

## Smart Step projection (A04, 2026-11-20)

`inventorySession.paidSteps` receives the progress projection; `bindPaidStepsListener` feeds reactive `heroStore.paidSteps` and `loadKnowledge` hydrates it. Reset both with their sessions. Never compute the counter from local heroSteps or persist a second local copy. `services/hero-movement/world-step-context.ts` reads equipped stats with engine `resolveHeroStats`; hero planner and `useMovePreview` call engine `travelStepBudget` with this context. The plain inventorySession object alone cannot drive computed preview updates. Zero Will can still afford the next free step, but cannot skip an unaffordable paid step to reach a later free one.

Wisdom feedback (A05, 2026-11-20): all rewards come from the server progress projection. HallSession.lastFast is optional for old saves and drives the quick-answer label; lastAward may be greater than 1 from Wisdom even for a slow answer, so it is not a speed signal. Battle rewards update knowledge.current, not the battle card’s turn budget.

Wisdom rename: canonical wisdom, legacy focus deprecated but still implemented for owned tokens, same reward stat/cap 5 and localized name. No focus generation profile. The obsolete Hall-only wisdom effect and hallWillReward reserve are removed. A06 is merged into A05, not another attribute to implement.

Yield (A08) is removed (RT-2, 2026-12-29): no tool changes a harvest, and no resource amount is shown.

Block sides (A10 connection, 2026-11-21): battle-hero-card, battle-tool-hex and use-battle-reaction read itemShieldBase/itemShieldSides/shieldCapacity from engine. useHeroDetails resolves equipped tokens through resolveHeroStats for actual sides, including the individual shield and total cap. BattleItem has no shieldCapacity field (T8-1); never add it in UI. Existing event/command paths remain unchanged.

## Dimension identity (D2, 2026-11-22)

**Light colours come from the engine (DA3a, 2026-11-24).** `render/light.ts` keeps only `LIGHT_FRAME_URLS: Record<TLightColor, string>` (engine light id → frame file; a new light id in the engine record is a type error here); `LIGHT_NAME_COLOR` and `LIGHT_NAME_FRAME_URLS` are built from engine `LIGHT_NAMES`/`LIGHTS_BY_NAME`, and `token-look.ts` maps a light tone with `lightNameOfTone`. Never write a hex colour or a light list in the web. **DA3b (2026-11-24):** view fields are `tokenType` (`HexInfoView.tokenType`, tooltip `tokenType`) and `lightName` (tooltip, hero hands); the token-type label is `t(tokenTypeTextKey(kind))` (`content.tokens.tokenType.*`, `itemTooltip.rarity.*` is gone). DOM names (DA7): testid `hex-info-token-type`, `data-light`, `.tip__token-type`, `.light-glow`, `--light`. The tool hex start position is `heroToolStore.heroHex` (prop `hero-hex`).

Token ownership is engine data: `ItemToken.dimension`; tokenless items use authored catalogue ownership. Use engine `itemDimensionOf`, never current location or duplicated family mapping. ALIEN replaces God Executor in labels; persisted legacy normalization is handled by engine readers.
