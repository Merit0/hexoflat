# Loot flight, token light, sprites

## Dimension-owned loot (D5, 2026-11-22)

World, quest and battle loot must retain the server-supplied token through projection/view models and use `itemLook({ key, token })` for its stored sprite and family light. Never recolor it to the current board or resolve only the generic key when a token exists. Coins keep their no-light look. Quest layer signatures include token id/sprite/family/origin so a same-key replacement redraws. Preload the known light frames through questLayerAssetPaths/battleAssetPaths; dynamic token textures use onTextureReady and release listeners when entries/layers are replaced or destroyed. Hidden loot stays hidden. Sprite tooling keeps canonical family naming; ALIEN is unique-only. No new art is required for metadata changes.

## Loot flight (L2c, 2026-11-13)

`layers/loot-flight-layer.ts` is created after the hero layer in `use-hex-board.ts` (tiles -> hero -> loot in flight; `loot-layers.test.ts` pins the order) and fed by the `lootFlight` option. Durations live in `render/loot-timing.ts` (`lootSchedule`, at most 800 ms in all). `tiles-layer.ts` takes `isObjectHidden(key)` (a flying item keeps its tile sprite at alpha 0 until `landLootFlight`) and draws the opened chest (`chest-open`) with `EMPTY_CHEST_ALPHA`. The battle board has its own seam and does not use this layer yet.

## Dimension identity (D2, 2026-11-22)

Light frames (DA3a, 2026-11-24): the frame URL of a token or light name comes from `LIGHT_FRAME_URLS` in `render/light.ts` (was `render/rarity.ts` before DA3b), keyed by the engine light id of the `DIMENSIONS` record; colours are the record's `light.color`. Do not add a second light table in a layer.

The exceptional token family/light tone is ALIEN (`alien`, `alien-unique`), replacing God Executor. Keep the existing red frame asset. Render tokens from their own family/identity, not their generic catalogue key. Saved legacy family normalization belongs to the engine token reader.

Sprite fallback (DA4, 2026-11-24): `tokenSpriteUrl` is the engine `resolveTokenSprite(manifest, token)`. Never read `token.sprite` to draw: it is `null` for a fallback and absent on a unique. The light comes from the token itself. Do not write another fallback in a layer.
