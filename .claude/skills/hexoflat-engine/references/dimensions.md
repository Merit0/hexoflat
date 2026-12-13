# Dimensions and token type

## Dimensions (D6, 2026-11-22)

`docs/DIMENSIONS-PLAN.md` tracks implementation; D1–D6 cover ownership, source-scoped generation, relations, compatibility/presentation and lifecycle verification. `dimension` is immutable ownership. `sharedWith: 'all' | Dimension[]` extends the availability of a base without changing the base owner; a token made from a shared base takes the dimension of its carrier (D4). Default is private. Coins, scroll and potions are shared everywhere; Use `availableInDimension` for this rule, never duplicate comparisons in web code.

`content/base-items.content.ts` authors separate concrete base definitions referencing shared mechanical `type`s. A new base needs a unique key, one owner and optional sharing/attribute allowlist; the registry validates/snapshots it. `GenerationContext.baseKey?` explicitly requests a base; generic type requests resolve only inside the source dimension's own/shared catalogue. A shared base keeps its owner and shares only the sprite and the template; the token takes the dimension, light and price range of its carrier (D4). Base attribute allowlists filter before RNG and validate overrides. No disabled type can generate. Uniques keep authored stats/skills/price; scoped selection/minting respects own/shared availability.

Tokens persist `dimension` and base-only `baseKey`. New output uses generatorVersion 6. `currentItemTokenSchema` and `itemTokenSchema` validate the same shape. Stored tokens preserve IDs, generatorVersion and rolled values.

The boss table guarantees only coins; do not introduce unapproved trophy items. Loot validates guarantees and filters candidates before RNG; never drop an illegal guarantee silently. All authoritative container/world paths pass source dimension. New chest/grave generation requires origin; inventory stock/raw pickup without scope cannot mint. Dev-only default grants remain explicitly EARTH. Pure table simulations may use the unscoped low-level helper; do not use it for authoritative acquisition. Trophy keeps a separate stream/namespace. Trader scope comes from authored origin or stall ownership; buyback/listings preserve existing tokens.

`itemDimensionOf({ key, token? })` prioritizes token identity over generic catalogue keys/current location. Stackables use their authored key; shared availability never changes stack identity. Containers must return normalized nested tokens, not just validate them. World hydration reports corrupt ownership instead of discarding equipment.

### World and quest scope (D4)

Every authored drawing/recipe has a dimension. `foreignPlacements` belongs to the recipe and permits only those concrete placement keys; shared items also pass `availableInDimension`. Authoritative pipelines, resource spawners/respawns and editor saves validate these relations. Keep errors specific to owner/operation/key/dimensions. Board serializers must round-trip dimension metadata. `LOCATION_DIMENSIONS` is derived from the board catalogue (`content/boards/board-catalogue.ts`); Heaven has no location yet. Gate/return-portal endpoint permissions live in `dimensions/world-connections.ts` by board role, separate from drop sharing. Refuse invalid travel before costs or mutation.

Quests declare no `dimension`: they declare nonempty `locations` of one dimension, and `questDimension(quest)` derives it. The camp board is only the acceptance/turn-in place: bone-hunter executes in UNDERWORLD/cave, resource quests in EARTH Silesia/north, scholar in EARTH camping and seekers in EARTH Silesia. Placement must target an execution location and own/shared object. Do not author Heaven quests until a Heaven location exists. Counting objective events require a trusted `payload.dimension`; never infer it from the resource/enemy owner or hero's later position. RESOURCE_GATHERED uses the accepted pending action source, BATTLE_CLOSED the battle source; the current Book of Will is Earth-only. Base rewards take the quest location dimension; optional `rewardDropContext { mapTier }` sets only the tier.

New worlds, expedition runs, copied fields, pending actions and squad battles snapshot dropContext. Always use captured source before deriving from current location/descriptor/caller context. Metadata-free existing saves keep their established fallback without rerolling; newly created fieldless expeditions still snapshot their authored quest source. Capture only server-owned source inputs, never command payload hints. Combat definition dimensions describe native actors/items/terrain; a traveling hero and owned gear stay portable. Skill schools are EARTH/Bionic, UNDERWORLD/Demonic and HEAVEN/Angelic; learning across schools stays allowed. Future quest generation must consume this existing schema/source contract; do not add an unused generator framework.

### Persistence and public views (D5)

The shared schemas validate the current item, drop context and quest offer shapes after the exact aggregate version check. Generic snapshots check the original payload checksum before hydration. A container with null contents stays unrolled. Journal replay returns stored event payloads with current projections and performs no additional command or ledger writes.

The Seeker writer captures the drop context at entry, and `parseQuestRun` validates that value. World loading retains the recorded source. The quest projection shows complete visible ground tokens and the public dimension. Unopened contents and generation secrets stay private. The battle projection exposes the public dimension when known and omits dropContext, tokenSecret and seed.

### Integration contract (D6)

### Dimension record is the single source (DA3a, 2026-11-24)

`DIMENSIONS` in `dimensions/dimensions.ts` (Zod-checked at module load by `dimensionConfigRecordSchema`) holds per dimension the `tokenType` and `tiers`; each tier has `light { id, color }`, a price rule `price` (base = `range`, unique = `manual`, the definition price; no unique range) and `sortRank` (inventory sort, 0 first). Nowhere/Alien has only `unique`. `BASE_TOKEN_TYPES`, `TOKEN_TIERS`, `LIGHT_TONES`, `LIGHT_COLOR_BY_TONE`, `LIGHT_NAMES`, `LIGHTS_BY_NAME`, `LIGHT_NAMES_BY_SORT_RANK` (= `TONE_SORT_ORDER`), `TOKEN_PRICE_RANGES` and `tokenPriceRangesSchema` are derived views in record order (Underworld, Earth, Heaven, Nowhere), and their types (`TBaseTokenType`, `TTokenTier`, `TLightTone`, `TLightColor`, `TLightName`) come from the record too. Never write a list of token types, lights or prices elsewhere, and never test `=== ALIEN`/`NOWHERE`: ask `tokenTypeAllowsTier(type, tier)` or `dimensionAllowsTier(dimension, tier)`. `dimension-config.test.ts` pins completeness and the old values/order.

Normal player commands never accept client dimension/dropContext as generation authority. Strict world schemas refuse those extra fields before mutation; scoped dev base specifications still refuse a named private foreign base. Keep complete owned token identity through inventory, equipment, trade/buyback/listings, travel and reload. Carrying a foreign token is allowed; fresh generation uses own/shared pools. Browser dimension tests verify deep token equality and public labels; real API tests verify private base and forged-source refusals. E2E unique arrangement uses existing authored content through guarded fixtures, not a new production spawn path. Source ids encode their parts; never put the generation seed (even encoded) inside them.

### One vocabulary (DA3b, 2026-11-24)

One meaning per word: `dimension` = world (Heaven/Earth/Underworld/Nowhere); `tokenType` = Spark/Idol/Gloom/Alien (`ETokenType`, `TTokenType`, `TBaseTokenType`, `BASE_TOKEN_TYPES`); `tier` = base/unique (`TOKEN_TIERS`, token field `tier`); `light` = glow (`TLightTone`, `TLightName`, `lightNameOf`). A drop is generated from a `DropContext { tokenType, mapTier }` (`tokens/drop-context.ts`; fields `dropContext`, quest `rewardDropContext`, trader `dropContext`, `locationDropContext`, `worldDropContext`, `dropContextOfBoard`). The word `origin` is free for `hero.origin` (DA6); `QuestRun.field.origin` (the location a Seeker field is cloned from) is the one persisted exception. Do not bring back `realm`, `rarity`, `family` or `TokenOrigin`. Full map: `docs/audits/dimensions-audit-plan.md` §2e O5.

L0a.3 removed the shared vocabulary and instance readers. `tokens/legacy-token-fixtures.ts` stores valid current shapes with their original IDs, historical generator versions, prices and rolled attributes.

Hero origin (DA6): `hero.origin` is a Dimension set once at creation, default Nowhere (`dimensions/hero-origin.ts`). It cannot change because nothing writes `heroes.data` after creation. Never derive a gameplay effect from it before C9 is decided.

`heroes.data` holds only `{ origin }` (P1b; name and creation date are columns) and is written only at creation (`HeroesService.findOrCreateByUserId`, strict `checkedHeroData`). A read strips legacy unknown keys with one dev log. There is no later write path (board-domain F0 deleted `updateLocation` and `updateData`); hero progress lives in the engine aggregates. Never write the column directly.

A new writer of `aggregate_snapshots` must store `schemaVersion` of the state it saves; `hero-rollback` requires the current version and validates the snapshot even in preview mode.

## Item token type

Content prints `tokenType: { kind: ETokenType, boss }` on tool/equipment/loot. Read it through `DEFAULT_ITEM_TOKEN_TYPE`, `lightNameOf()` and `itemTokenTypeOf(token)` in `src/content/token-type-rules.ts` — never re-declare a fallback. Write the token type explicitly on every new item. The UI name is `content.tokens.tokenType.<kind>` (`tokenTypeTextKey`); there is no second key family.
