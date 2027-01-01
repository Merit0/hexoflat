# Token types from content (T1b, 2026-12-03)

A new token type is one content entry (key, `spritePath`, tags, actions, `enter.transition`), a sprite file under `apps/web/public`, and `content.*` strings in `apps/web/src/locales/{en,uk}/content.json`. A kind that stands on a board also needs one entry in `world/enabled-token-kinds.ts`. An item needs no `HEXOBJECT_KEYS` entry for the inventory (TM-05B); a loot table still accepts only code keys.

A token type may declare `placement` for `canPlaceToken`: `terrain` accepts a terrain id or `PASSABLE`, and `avoidExit` excludes exits. The query always requires empty TOP.

A battle creature kind names its token type in `BATTLE_CREATURES[kind].token` (T6b-2): `battleTokenKeyOfKind(kind)` gives the key the croupier places on the battle board; the type holds `spritePath` and the killed-state `remainsSpritePath`, which `writeParticipant` puts on a fallen enemy. A new enemy kind is one catalogue entry plus one content type; no key check in engine or web.

A token type may carry `actorStands: false` (T4c-7a): no actor may stand on it; absent means yes, read by `tokenTypeLetsActorStand`. A `SOLID` collision is checked first, so a `SOLID` token omits the field (TM-02).

A loot definition omits what the code derives (TM-02): `loot.name` (the name is `title`), `traits.stackKey` (the key), `loot.amount` of 1 and `tokenType.boss` of `false`. `CONTENT` holds the raw entries, not the result of `parse`, so a Zod `.default()` has no effect there: make the field optional and give the reader the default. `placement` has no such default: without it `canPlaceToken` accepts each terrain. `tags` have no production reader.

A Will price of an action stands in `actions.<ACTION>.willCost` (TM-03): at most 10 for `USE`, at most 5 for each other action. `loot.usePrice` stays only for an item without a `USE` action (the disabled potions). `usePriceOf` reads both forms, and the schema refuses two different prices (`USE_PRICE_MISMATCH`). `USE` is not in `TOKEN_ACTIONS`, so no code reads `requiredTool` of a `USE` action on loot: `openHeroPortal` finds the scroll in the hand by its item id and key.

A token type may carry `battle: { blocks?, pushable?, hazard? }` (T4b-2): the battle reads only these capabilities (`boulder` is pushable, `saw` is a hazard), so a recipe that places a type with a capability needs no TypeScript (REQ-BT-12).

## Key type

- `THexobjectKey = TCodeHexobjectKey | TContentHexobjectKey` (`registry/hexobjects-registry.ts`). A code key is a literal from `HEXOBJECT_KEYS`; a content key is a branded string.
- `HEXOBJECT_KEYS` holds only keys that code names. Keys that only content and drawings name (`emitter`, `inferno`, `archer-watch`, `healing-spring`, `training-grounds`) are strings in content. A test gets them with `contentKey('archer-watch')`.
- `contentKey(raw)` / `isContentKey(raw)` (`content/content-keys.ts`) check the key against `CONTENT`. `contentKey` throws `TOKEN_UNKNOWN_KEY`.
- `hexobjectKeySchema` is `z.string().refine(isContentKey)`: input `string`, output `THexobjectKey`. Authoring types use the input: `TContentEntry`, `TContentEntries`, `StaticBoardDrawing`, `LegendEntry`. Code that reads a drawing legend converts with `contentKey` (`static-board-editor.ts`, `board-dimension.ts`).
- Content records are `satisfies TContentEntries`. `CONTENT_ENTRIES satisfies Record<TCodeHexobjectKey, TContentEntry>` keeps a compile check for code keys. `CONTENT` is cast once to `TContentCatalogue`; `validateContent` checks it.

## Load checks (`content/validate-token-types.ts`)

| Code                     | When                                                                  |
| ------------------------ | --------------------------------------------------------------------- |
| `TOKEN_UNKNOWN_KEY`      | a drawing legend, schema field or `contentKey` names no content entry |
| `TOKEN_KEY_PATTERN`      | the record key is not kebab-case                                      |
| `TOKEN_KEY_MISMATCH`     | `entry.hexobjectKey` differs from its record key                      |
| `TOKEN_CODE_KEY_MISSING` | a `HEXOBJECT_KEYS` value has no content entry                         |
| `TOKEN_SCHEMA`           | the entry fails `ContentDefinitionSchema`                             |
| `TOKEN_SPRITE_MISSING`   | no `spritePath` (exempt: `grave`, drawn by the battle grave look)     |
| `TOKEN_NAME_NOT_I18N`    | the title is not a `content.*` key (exempt: 26 legacy literal titles) |

Web tests close the loop: `render/content-sprites.test.ts` (every `spritePath` file exists) and `i18n/content-locale-completeness.test.ts` (every `content.*` key has en and uk text).

## Inventory: where a token type is read

| Map                      | Source                                                                                                                                                                      |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Key type and schema      | content (`isContentKey`)                                                                                                                                                    |
| Catalogue and validation | content (`CONTENT`, `tokenTypeFailures`)                                                                                                                                    |
| Factory                  | content (`getPrototype`); code only: `DELVE_DESCENT` `isLocked` override (descent lock)                                                                                     |
| Board sprite             | content `spritePath`; code only: `HERO_PORTAL_ENDPOINT` (portal layer), `grave` (battle grave look), `DELVE_DESCENT` (temporary map sprite in `tiles-layer.ts`, REQ-TOK-05) |
| Name, subtitle           | content i18n keys + `content.json`                                                                                                                                          |
| Actions, transition      | content `actions` and `enter.transition`; code only: per-key mechanics in `tool-hex-tile.vue` (scroll, coins, stash, book, board, stall, fireplace)                         |
| Hover card               | content (`getMeta`); optional icon in `ITEM_ICON_BY_KEY`, else the group icon; chest and delve tags are their own mechanics                                                 |
| API `/content`           | content (`Object.keys(CONTENT)`, `isContentKey`)                                                                                                                            |

## Tests

- REQ-TOK-03 `content/token-catalogue.characterization.test.ts`: snapshot of every type (prototype, meta, tags, object, transition).
- REQ-TOK-01, 04 `world/token-type-content.test.ts`; REQ-TOK-01 API `world/token-type-fixture.integration.spec.ts`; REQ-TOK-04 web `i18n/token-type-fixture.test.ts` (web REQ-TOK-02 left with the hex card in H-2).
- Fixture `content/boards/token-type-fixtures.ts`: `test-heaven-gate` (placeholder sprite, ENTER to `fixture-heaven`). Tests mock `content-map` (`contentWithFixtureToken`) and `board-catalogue` (`withTokenTypeFixture`). Only the fixture file may hold the key.
