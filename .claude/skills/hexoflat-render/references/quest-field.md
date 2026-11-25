# Quest field

## The quest field (Q4)

`render/quest/use-quest-board.ts` is a third seam (like the battle board): it fits the field (`fieldWorldRect`: fog, open hexes, border and terrain) and syncs one layer, `layers/quest-numbers-layer.ts` (fog, origin terrain from `model.terrain` drawn with `terrainLook` and never fogged, floor, numbers, gold hint, footprints, chest, door, ground stacks; hero token in its own layer). The field of a new run is a clone of the origin map (~400 tiles on Silesia), so the layer keeps every tile in a map keyed by category + hex with a content signature and rebuilds only the tiles whose signature changed (a full rebuild per projection was slow and could destroy the tile between pointerdown and pointerup). Build it from the pure `QuestFieldModel`; never read stores in the layer. Add new always-needed sprites to `questLayerAssetPaths`.

## Loot on the quest field (QC2, 2026-11-14)

`use-quest-board.ts` owns a `loot-flight-layer` (above the quest layer) and plays `lootFlightRequest`; `quest-numbers-layer.ts` takes `isHidden(key)` (`isLootFlightPending`) so landing stacks stay hidden until the flight lands, then `resync()`. Empty chest = `EMPTY_CHEST_ALPHA` (0.45), hero token is added after the chest so it stands above it. The canvas `data-ready` is ANDed with `!lootFlying`.

## Quest tool overlay (2026-11-15)

The quest field uses the same `board-overlay-layer.vue` and `tool-hex-anchor.vue` as the world for camera translation, screen hex sizing, left/right flip and the 120 ms position transition. `quest-tool-hex.vue` only supplies its icon/action/working state. Do not restore quest-specific `worldToScreen` positioning or nearest-pointer orbit logic.

- Treasure Seeker world entry (2026-11-15): the field draws a camping-door object at `questExitHex(start)`. Camera bounds include one neighbouring ring outside the radius-6 field so that door remains visible. It is not part of the generated number trail. The field model's `exit` supplies hover/tool geometry; click still only walks, the hand enters the portal.

- Gate lock labels resolve the shared object action destination (legacy `enter` remains supported), so action-defined WORLD destinations use the same sealing countdown.

- Quest borders (2026-11-15): `QuestFieldModel.border` is a radius-7 ring outside the radius-6 numbered field, using existing tree/rock sprites with one camping-door replacement. Preload border assets. All quest tiles report pointer hover; only walkable cells report taps. Border blockers are informational and do not dispatch resource actions.
