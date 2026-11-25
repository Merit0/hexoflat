---
name: hexoflat-render
description: How the PixiJS hex-board renderer is wired in apps/web/src/render — layers, the dirty-tile flush, world-unit hex sizing with the board camera, and the board-ready signal. Use when a task touches apps/web/src/render/**, adds or changes a visual layer on the hex board, deals with tile sprites, hex pixel geometry, canvas sizing or scaling, or when something renders in the wrong place or not at all.
---

# The hex-board renderer

PixiJS renders the board. Vue owns the surrounding DOM and feeds the renderer reactive inputs. The seam between them is `apps/web/src/render/use-hex-board.ts`.

## Layout of `apps/web/src/render/`

```
pixi-app.ts          bootstrap of the Pixi Application; renderer resolution is boardResolution(dpr) = max(2, dpr): a 1x screen gets a 2x buffer that the browser shrinks (supersampling, smooth token outlines). Mipmaps and a canvas-resampled texture copy were tried for 1x grain and did not help (2026-11-18); do not go back to resolution = dpr
use-hex-board.ts     the Vue<->Pixi seam of the world board; owns all layer lifecycles
use-observed-board-app.ts  shared Pixi lifecycle of the quest and battle boards (ResizeObserver start, one app, dispose)
board-camera.ts      world hex size, fit/follow camera, world->screen mapping
hex-geometry.ts      hex pixel math
texture-cache.ts     texture reuse; preloadTextures(paths) awaits loads
token-utils.ts       token drawing helpers
tile-dirty-tracker.ts  which tiles changed since the last flush
layers/
  tiles-layer.ts          the board itself (hover/move callbacks get a `TilePointer`: cursor x/y plus an `anchor` {centerX, top, bottom} of the hex in screen px, camera included; the hex hover card positions itself from it)
  hero-layer.ts
  move-preview-layer.ts
  squad-watch-layer.ts     thin highlight of the hexes a watcher squad sees (squads themselves are hexobjects drawn by tiles-layer with the `creature` fit)
  camp-heal-layer.ts
```

## Dimension-owned loot (D5, 2026-11-22)

World, quest and battle loot must retain the server-supplied token through projection/view models and use `itemLook({ key, token })` for its stored sprite and family light. Never recolor it to the current board or resolve only the generic key when a token exists. Coins keep their no-light look. Quest layer signatures include token id/sprite/family/origin so a same-key replacement redraws. Preload the known light frames through questLayerAssetPaths/battleAssetPaths; dynamic token textures use onTextureReady and release listeners when entries/layers are replaced or destroyed. Hidden loot stays hidden. Sprite tooling keeps canonical family naming; ALIEN is unique-only. No new art is required for metadata changes.

## The battle board (`render/battle/`)

The battle board has its own seam, `render/battle/use-battle-board.ts`, separate from `use-hex-board.ts`: the dungeon map stays frozen in `world-map-store` during a battle (R-FIELD-5), and the battle board renders straight from the engine battle state. Layers: `layers/battle-board-layer.ts` (tiles drawn exactly like map tiles — hex mask + the biome's floor sprite, cover fit; pillars and boulders use the `stone-wall`/`rock` `spritePath` from `CONTENT`; rubble/ledge/oil/saw are temporary token SVGs in `public/hex-assets/battle-tokens/`; the saw token spins on the ticker only while the layer is visible. Never draw procedural terrain or invent a look — reuse the map's sprites, Oleh's design is fixed), `layers/battle-token-layer.ts` (shared hex token per creature + hearts, no rims), `layers/battle-overlay-layer.ts`, and the map's own `layers/move-preview-layer.ts` for movement: no prices on reachable hexes; hovering a hex shows the path and the total Will cost on the final hex only, like moving on Silesia (`battleMovePreview` in `composables/battle-board-tap.ts`). Overlays come from the pure `battle-overlay-model.ts`, which reads only `projectBattleForViewer` (never the hidden strike side) and is unit-tested; colours live in `battle-look.ts`. Battle hexes are axial and reach pixels through `battleHexToOffset` + `calcHexPixelPosition`, so they share world units with the map. Input: tiles in `battle-board-layer` are the only hit targets (`onHexTap` in the layer deps → `battle-board.vue` emits `hex-tap`); the overlay and token containers are `eventMode = 'none'` so they never swallow a tap. The gold glow on targeted tokens comes from `BattleOverlayModel.targets` (creature ids), passed to `battle-token-layer.sync`. `battle-board.vue` has a default slot drawn over the canvas — the timed-task window lives there. **One item→sprite rule:** `render/battle/battle-tool-key.ts` `battleToolKeyOf(itemKey)` decides the sprite for the swinging tool (plan `toolKey`), the splash condition (`toolKey !== HAND`) and the enemy row hands (`composables/battle-row-hands.ts`); never call `hexobjectOfBattleItem` directly for display, it returns null for enemy-only items and would fall back to the hand. **Hit splash:** the plan puts `splashAt: BattleHex[]` on each `strike` step: the target when `STRIKES_RESOLVED` says `hit` with damage, plus every `STRIKE_SWEPT` victim with damage, and nothing for `HAND` or a full block. `sampleStrikeFx` returns `splash: { at: Point[], progress } | null` (pure, from `BATTLE_MOTION.splashStart`), `battle-fx-layer` keeps a growing pool of sprites (one per hurt creature) and picks the frame with `splashFrameIndex`, and `render/blood-splash.ts` loads `blood-splash-sprites-vfx.json` (one 264-px-frame atlas, `vfx.png`) through `Assets.load` as a spritesheet (`animations.splash`); `preloadBloodSplash()` runs with `preloadTextures` in `use-battle-board.ts`. The old procedural blood drops (`battle-wound-drops`, `wounds` in the scene) are gone. Keep atlas frames small: one sprite is reused for every hit. The strike step's `splashAt` is computed in `battle-animation-plan.ts` from `STRIKES_RESOLVED` / `STRIKE_SWEPT` (never from `STRIKE_LANDED` alone: it is also emitted for a fully blocked blow). **Death and graves:** `CREATURE_FELL` becomes a `fall` plan step (fade, `deathFadeMs`) after the strike and shake; `BattleAnimationQueue.frame().dying` lists creatures whose fall has not finished, `battle-animator` passes it to `tokens.setDying`, and `battle-token-layer` draws a hp ≤ 0 creature as a token while it is dying and as a procedural gravestone afterwards: the `BATTLE_GRAVE_SPRITES[side]` sprite (enemies: `skeleton-grave-token.png`, in `battleAssetPaths`) or, with no sprite for that side, the procedural slab (`layers/battle-grave.ts`, `BATTLE_GRAVE_LOOK`). Graves are render-only and survive resyncs (rebuilt from `hp <= 0` creatures in the scene), so a reload mid-battle still shows them. Add a sprite for another side by extending `BATTLE_GRAVE_SPRITES`. **Textures are preloaded:** `use-battle-board.ts` `start()` awaits `preloadTextures(battleAssetPaths(biome))` (`texture-cache.ts`, `battle-look.ts`) before creating layers, because `getTexture` is lazy and returns `Texture.EMPTY` until loaded, so a creature could be invisible at battle start. A new battle sprite (creature, terrain token, object) must be added to `battleAssetPaths`. `/dev/battlefield` (dev build only) plays a whole battle: deploy card, START BATTLE, the BATTLE tab beside the board. Damage numbers: `layers/battle-damage-layer.ts` floats the damage of every strike (never 0) for `BATTLE_TIMING.damageNumberMs` from the upper-right corner of the hit hex; it owns its ticker (the animator's ticker stops when the queue idles), and the queue hands over `frame.numbers` once per strike step. A fully blocked blow adds a `shake` step with style `soft`.

### How a sprite sits in a hex cell — by hexobject group

`render/object-fit.ts` is the only place that decides it: `HEXOBJECT_FIT_RULES` maps each `EHexobjectGroup` to its rule — `creature`, `construction` (incl. `resource`), `pickup` (`loot`/`tool`/`equipment`, 0.7 of the cell, centred). `applyObjectFit(sprite, w, h, group)` is used by `tiles-layer` (incl. squad tokens), `battle-board-layer` (walls, boulders, rubble/ledge/oil/saw as `CONSTRUCTION`) and `hex-token` (`CREATURE`). Change a rule there, never per layer.

### Battle camera = map zoom

The battle board is drawn at the zoom of the map it came from: `fitAtReferenceZoom` in `board-camera.ts`, fed by `battle-board-area`'s `referenceFrame` (the current map frame in `hex-world-map.vue`, the cave model frame on `/dev/battlefield`). A hex is the same size on screen on the map and on the battle board.

### Creature tokens — one component

Every creature (hero on the map, squads on the dungeon map, heroes and enemies on the battle board) is drawn by `render/hex-token.ts` (`createHexToken`): a hex mask + the sprite cover-fit to the whole cell, body pivoted at the centre. No borders, rims, glows or stack shadows on creature hexes. Sprites come from one map, `creatureSprite(side, kind)` in `render/creature-sprites.ts` (hero `human-hex.png`, skeleton king `enemy-assets/boss-hex-images/skeleton-king-hex.png`, other enemies `enemy-assets/enemies-sprites/skeleton-hex.png`; all 512×512 from Inkscape). Never size or frame a creature differently from the hero.

### Battle animations (B7)

- **Every duration lives in `render/battle/battle-timing.ts`** (`BATTLE_TIMING`, incl. the enemy-turn pause the driver uses; `BATTLE_MOTION` for amplitudes). Never hard-code a millisecond value in a layer or service.
- **Source = `battleStore.takeEvents()` only** (already projected, so an enemy strike has `fromHex: null`). `use-battle-board.ts` takes the queue in `syncAll`, after the tokens are synced to the _final_ state; events queued before the Pixi app exists are discarded.
- Pipeline, all pure and unit-tested except the last two: `battle-animation-plan.ts` (events + final creatures → steps; positions are rewound from the final state through each event's `from`) → `battle-animation-sample.ts` (step + progress → token pose / strike fx) → `battle-animation-queue.ts` (plays steps in order, holds a token at its pre-step pose until its turn) → `battle-animator.ts` (ticker glue) → `battle-token-layer.pose()` + `layers/battle-fx-layer.ts`.
- **Engine never waits.** State is already final; poses are drawn over it. The token layer keeps a `Map` of tokens and re-applies poses after every `sync`, so an overlay redraw mid-animation does not snap a token.
- **One overlay recipe for every board:** DOM things over a Pixi canvas (the tool hex, later anything else) live in `components/gui/board/board-overlay-layer.vue`, which applies `boardOverlayStyle(camera, frameRect)` (`render/board-overlay-style.ts`) — the same div the Silesia map uses. Inside it the tool hex is `gui/tool-hex/tool-hex-anchor.vue` (position + flip from offset coords and `tileScreenSize`) around `tool-hex-face.vue` (look). The map's `tool-hex-tile.vue` and the battle's `battle-tool-hex.vue` only supply data. Never compute `camera.x + …` by hand in a component. The battle board hands its camera out through `onCamera` (read-only).
- **The battle board must not rebuild on hover.** `use-battle-board` syncs layers through `createBattleSyncGate` (`render/battle/battle-sync-gate.ts`): the board, overlay and token layers are rebuilt only when their real content changed (board / boulders / biome identity, overlay marks, creatures / active id / targets). The view-model makes a new `scene` / `overlay` object on every hover, so a watcher on object identity rebuilt ALL tiles and tokens on each pointer move — saw blades reset to rotation 0 ("animations stop when the cursor moves") and tiles were replaced between pointerdown and pointerup, so clicks were lost. Never put per-hover state into what a layer rebuilds from.
- **Never destroy a Pixi app with `destroy(true, …)` while another app is alive (map + battle board).** The boolean `true` makes the renderer release Pixi's GLOBAL pools (batch pool, …), which the other renderer still uses — its next frame throws `Cannot read properties of null (reading 'clear')` and the board goes blank until a refresh (found 2026-10-29 after leaving a won battle in the cave). `HexBoardApp.destroy` passes `{ removeView: true }` (no `releaseGlobalResources`). The e2e `Verify leaving a won battle in the cave …` guards it through `PageErrorsComponent`.
- **Every creature walks the same way:** each `CREATURE_MOVED` (hero or enemy) is one `walk` step of `BATTLE_TIMING.stepMs` (190 ms, easeOutCubic — the Silesia hero step). A strike is one `strike` step of `BATTLE_TIMING.strikeMs` (2000 ms, a deliberate pause): the sword flies from the attacker's own hex to the target with the ring lit, then the hit shake. Oleh asked to see enemy moves and hits (2026-10-29), so the old hidden enemy path (`vanish`/`appear`) is gone.
- **Input lock:** the board emits `animating` → `battleStore.setAnimating`; `act` refuses everything except `answer-task`/`task-timeout`, and `needsEnemyTurn` is false, so `use-battle-enemy-driver` starts its pause only after the animation ends. `battle-board` exposes `data-animating` for e2e.

## The quest field (Q4)

`render/quest/use-quest-board.ts` is a third seam (like the battle board): it fits the field (`fieldWorldRect`: fog, open hexes, border and terrain) and syncs one layer, `layers/quest-numbers-layer.ts` (fog, origin terrain from `model.terrain` drawn with `terrainLook` and never fogged, floor, numbers, gold hint, footprints, chest, door, ground stacks; hero token in its own layer). The field of a new run is a clone of the origin map (~400 tiles on Silesia), so the layer keeps every tile in a map keyed by category + hex with a content signature and rebuilds only the tiles whose signature changed (a full rebuild per projection was slow and could destroy the tile between pointerdown and pointerup). Build it from the pure `QuestFieldModel`; never read stores in the layer. Add new always-needed sprites to `questLayerAssetPaths`.

## The contract

`useHexBoard(options)` takes reactive inputs (`ComputedRef`/`Ref`) and callbacks — never raw values. Adding a visual feature means:

1. A new file in `layers/` exporting `createXLayer(...)` returning a layer object with a `sync(...)` method, matching the existing layers' shape.
2. A new entry in `UseHexBoardOptions`, passed as a `ComputedRef`.
3. Lifecycle wiring in `use-hex-board.ts` (create, `sync` on watch, destroy on unmount).

Do not reach into Pinia stores from inside a layer. Layers receive data; the seam reads the stores. (`use-hex-board.ts` itself does import two stores today — that is existing wiring, not a pattern to copy into new layers.)

## Dirty-tile flushing — the part that bites

Deep-watching the whole tiles array on every mutation is too expensive, so the board tracks which tiles changed:

- Mutating code calls `markTileDirty` / `markTilesDirty` / `markAllTilesDirty` on `world-map-store`.
- Those add ids to `tile-dirty-tracker.ts` and bump a shallow `dirtyTick` counter.
- The tiles-layer watcher watches `dirtyTick` (cheap), then calls `consumeDirtyTileIds()` to get the set and clear it.

**The trap:** this is hand-maintained. Mutate a tile without marking it dirty and the change is invisible on screen until something else forces a redraw — with no error anywhere. Any new code path that mutates tiles must mark them.

Use `markAllTilesDirty()` as the safety net whenever the exact changed set is not cheaply knowable (fresh map, load from storage, a `WORLD_TICK` reporting `changed` with no per-tile detail, location switch).

> Direction of travel: `dirtyTick` is a lossy re-derivation of information the engine already emits as domain events, and the plan is to drive the renderer from the event stream instead. Until that happens, keep marking tiles.

## Sizing: world units + a camera

There is exactly one source of truth for hex size: `HEX_WORLD_WIDTH`/`HEX_WORLD_HEIGHT` in `render/board-camera.ts`. Every layer draws in these fixed world units (`getTileSize()` returns the constant); nothing reads a CSS variable or measures a DOM element to learn the tile size.

- **Canvas = the whole stage, camera = the pane.** `useBoardCamera` (`composables/use-board-camera.ts`) measures the `.hex-map` pane (for the camera) and the scene root (for `canvasSize`). The canvas is as wide as the stage and clipped by the pane's `overflow: hidden`, so it only resizes when the window does — the hero panel's 260 ms collapse transition moves the camera, never the canvas. The canvas buffer never grows with the board.
- **Resizing clears the WebGL buffer.** `renderer.resize()` resets the canvas, and the `ResizeObserver` fires after the ticker has already rendered that frame — so without an immediate render the frame is painted blank. `use-hex-board.ts` therefore applies resize + camera and calls `renderNow()` in the same watcher, and `resize()` skips no-op sizes. Keep them together.
- **Camera offsets are snapped to device pixels** (`snapCameraToPixels`, applied once in `useBoardCamera` so Pixi and the DOM overlays get the same value); fractional offsets make textures shimmer while the camera slides.
- **Camera = `worldContainer` transform.** `fitBoardCamera()` is a pure function: zoom fits the whole board frame into the pane, clamped to `[MIN_CAMERA_ZOOM, MAX_CAMERA_ZOOM]`. When the board fits, it is centered; when `MIN_CAMERA_ZOOM` keeps it bigger than the pane, the camera follows the hero and is clamped so no gap opens past the frame edge. `setCamera()` applies it to `worldContainer`.
- **DOM overlays** (`tool-hex-tile`, dev coordinate labels) live in `.hex-board-overlays`, translated by the camera offset. That container sets `--hex-tile-width/height` to the **on-screen** tile size (world × zoom), and children position themselves with `calcHexPixelPosition(coord, screenTileW, screenTileH)`. Never size an overlay from a global CSS variable or scale it with a CSS `transform: scale()` — that is what made overlays drift from the board before.
- **e2e** reaches tiles through `getTileFraction()` in `e2e/create-test-api.ts`, which maps a tile center through the same camera (`worldToScreen`). Any new geometry the tests need must go through the camera too.

Pane measurement has the same race the old tile probe had: a single read can land before layout settles and return 0. Keep the `ResizeObserver` plus the bounded polling fallback in `useBoardCamera`. **Do not replace it with a one-shot measurement.**

## `onBoardReady`

"Vue mounted" is a much weaker signal than "the board is interactive" — Pixi init and the pane measurement both resolve asynchronously afterwards. `onBoardReady` fires once the renderer has presented its first frame with every layer synced, and drives the `data-ready` attribute the e2e suite waits on. Anything that needs a usable board must wait for this, not for `onMounted`.

**Render stats for e2e (M3, 2026-11-16):** `render/render-stats.ts` counts live board apps (`createHexBoardApp` calls `trackBoardApp`, its `destroy` releases once), reads `Ticker.shared.count`, and asks the world `hero-layer` whether its token reached its hex (`registerHeroToken`, the newest board wins, a late unregister of the old one is ignored). The hook `getRenderStats()` exposes it. A new board factory must go through `createHexBoardApp`, and a layer with a long-lived shared-ticker listener raises the idle baseline the e2e guard compares with, so remove listeners when idle.

## Checklist before finishing

- [ ] New visual = new layer file + `UseHexBoardOptions` entry + lifecycle wiring
- [ ] Layers receive data; they do not read Pinia
- [ ] Every new tile mutation path marks tiles dirty
- [ ] Hex size comes only from `board-camera.ts`; overlays position through the camera; pane `ResizeObserver` left intact
- [ ] A new always-needed sprite is in a preload list (`battleAssetPaths` for battle), not left to lazy load
- [ ] Anything gating on board readiness uses `onBoardReady`, not `onMounted`

## Loot flight (L2c, 2026-11-13)

`layers/loot-flight-layer.ts` is created after the hero layer in `use-hex-board.ts` (tiles -> hero -> loot in flight; `loot-layers.test.ts` pins the order) and fed by the `lootFlight` option. Durations live in `render/loot-timing.ts` (`lootSchedule`, at most 800 ms in all). `tiles-layer.ts` takes `isObjectHidden(key)` (a flying item keeps its tile sprite at alpha 0 until `landLootFlight`) and draws the opened chest (`chest-open`) with `EMPTY_CHEST_ALPHA`. The battle board has its own seam and does not use this layer yet.

## Graves and loot in a battle (L3b, 2026-11-14)

`battle-token-layer.sync(creatures, activeId, targets, graves?)` draws graves as hex tokens from `collect.graves` (sprite `BATTLE_GRAVE_SPRITES.enemies` = `grave-hex.png`, `EXAMINED_GRAVE_ALPHA` 0.45); a dead enemy is not drawn as a second grave when `collect` exists and a creature still falling holds its grave back. `layers/battle-loot-layer.ts` draws ground items (skips hexes with a pending flight). `render/battle/grave-flights.ts` plays `GRAVE_LOOTED` through the shared `loot-flight-layer` (≤ 800 ms) and reports busy to `onAnimating`; the sync gate has a `loot` flag. Unit tests: `battle-token-layer.test.ts`, `loot-flight.test.ts` (`gravePlayedOf`).

## Walk onto a grave before the loot flies (L5, 2026-11-14)

`CONTAINER_OPENED` (kind grave, `actorId`) becomes a `walk` step in `battle-animation-plan.ts` (from the entry hex to the grave, `BATTLE_TIMING.stepMs`; none when `nothing: true`, `rewind` puts the hero back on `from`). The flight is shifted by `graveWalkLeadMs` through `lootSchedule(count, leadMs)` / `planLootFlights(played, leadMs)`, so walk plus flight stay inside `LOOT_TIMING.maxTotalMs` (800); items stay hidden from the first frame (`pending`).

## Loot on the quest field (QC2, 2026-11-14)

`use-quest-board.ts` owns a `loot-flight-layer` (above the quest layer) and plays `lootFlightRequest`; `quest-numbers-layer.ts` takes `isHidden(key)` (`isLootFlightPending`) so landing stacks stay hidden until the flight lands, then `resync()`. Empty chest = `EMPTY_CHEST_ALPHA` (0.45), hero token is added after the chest so it stands above it. The canvas `data-ready` is ANDed with `!lootFlying`.

## Quest tool overlay (2026-11-15)

The quest field uses the same `board-overlay-layer.vue` and `tool-hex-anchor.vue` as the world for camera translation, screen hex sizing, left/right flip and the 120 ms position transition. `quest-tool-hex.vue` only supplies its icon/action/working state. Do not restore quest-specific `worldToScreen` positioning or nearest-pointer orbit logic.

- Treasure Seeker world entry (2026-11-15): the field draws a camping-door object at `questExitHex(start)`. Camera bounds include one neighbouring ring outside the radius-6 field so that door remains visible. It is not part of the generated number trail. The field model's `exit` supplies hover/tool geometry; click still only walks, the hand enters the portal.

- Gate lock labels resolve the shared object action destination (legacy `enter` remains supported), so action-defined WORLD destinations use the same sealing countdown.

- Quest borders (2026-11-15): `QuestFieldModel.border` is a radius-7 ring outside the radius-6 numbered field, using existing tree/rock sprites with one camping-door replacement. Preload border assets. All quest tiles report pointer hover; only walkable cells report taps. Border blockers are informational and do not dispatch resource actions.

## One active gameplay renderer (2026-11-15)

`hex-world-map.vue` is the persistent shell. `gameplay-board-host.vue` uses exclusive `v-if` branches for world (`world-map-board.vue`), quest and battle. Never keep a hidden world canvas mounted beneath another board. Each renderer disposes its Pixi app, listeners and effects on unmount. The world camera takes the persistent stage element to preserve pane sizing. Test hooks obtain world camera/readiness through the host. `ActiveBoardComponent` asserts one canvas in browser transitions.

Seeker floor, border, exit and background come from `QuestProjection.board`, produced by the registered engine recipe `treasure-seeker-map`. `quest-field-model.ts` adapts this public projection; do not regenerate geometry in the frontend. World and quest use the single shared hex-info tooltip with active-map object lookup; battle retains its specialized tooltip.

Map answer colors (2026-11-15): `buildQuestField` maps the server's final `answerReview` mask to path hex coordinates as `answerCorrect`; `quest-numbers-layer` renders those numbers green/red with a dark outline, overriding hint styling. Unchosen hexes and paths without a review retain their normal number style.

Quest camera scale (2026-11-16): the board host supplies the saved world frame to `quest-field-area.vue`; `useQuestBoard` reuses `fitAtReferenceZoom`, as battles do, instead of fitting a separate quest zoom. The shared helper accepts optional hero focus for clamped following on larger fields. Quest offsets use the same pixel snapping as the world, and reference/viewport changes re-fit without mounting a background canvas. Browser entry checks compare actual screen spacing between adjacent world and quest hexes.

## Board app lifecycle and shared-ticker animations (2026-11-16)

- **Quest and battle boards start Pixi only through `useObservedBoardApp`** (`render/use-observed-board-app.ts`): a `starting` guard so a `ResizeObserver` callback during `app.init` or texture preload never creates a second `Application` on the same canvas, the latest pane size goes to `onStart`, an app that finishes after unmount is destroyed, and `onDispose` (layers, e2e probe) runs before `app.destroy()`. Pass preloads as `prepare` and a `source` label. A start that throws (`createHexBoardApp` or `prepare`) destroys the created app, logs `[board] <source> failed to start`, calls the optional `onError`, and the board never starts again (no second app on a later resize; MAPFIX-6). Never add another `if (pixi) fit() else start()` copy. The world board keeps its own `onMounted` start (pane polling in `useBoardCamera`). Tests: `use-observed-board-app.test.ts`.
- **A layer that runs a tween on `Ticker.shared` must cancel it in `destroy()` and before replacing it.** A destroyed Pixi `Container` has `position === null`; a frame that still touches it throws, the handler never removes itself, and every later `Ticker.shared` listener (hero walk tween, portal tweens, loot flights) stops running, which also leaves `portalFxBusy` stuck and blocks walking. `loot-flight-layer.ts` keeps its `Tween`, cancels it in `clear()`/`destroy()`, and lands nothing once destroyed (`loot-flight-layer.test.ts`). Follow-ups are in `docs/architecture/map-architecture-improvement-plan.md`.
- **Nothing from a board survives its unmount (MAPFIX-3, 2026-11-16).** `runTween` catches a throwing frame (removes its handler, settles `done`, logs once); every shared-ticker tween should go through it (`hero-layer.tweenTo` does). Portal holds are tokens with tracked timers, cleared by the board's `registerPortalFx` unregister. Every board dispose calls `finishLootFlights()` (battle: `graveFlights.cancel()`). A new module-level timer or busy flag driven by a board must be reset by that board's dispose; guard with a mount/unmount test like `use-hex-board.lifecycle.test.ts` (warm Vue up with `createApp(Board)` in `beforeAll`, or its devtools-hook timer counts as pending).
- **Ticker subscriptions go through one helper (MAPFIX-3b, 2026-11-17).** Never call `ticker.add`/`addOnce` (shared or app ticker) in `render/`; use `subscribeTicker(ticker, callback, { source, priority?, once?, onFailure? })` from `render/ticker-subscription.ts`, keep the returned unsubscribe as the owner's handle and null it in `onFailure`. A throwing callback is removed and logged once (`[ticker] <source> …`); every other listener keeps running. `render/ticker-guard.test.ts` enforces this (test files may still add raw listeners).

Block sides (2026-11-21): battle-tool-key identifies native shield tools through engine itemShieldBase; battle-overlay-model uses shieldCapacity for guarded foe decoys. Renderer never derives capacity from obsolete BattleItem.shieldCapacity fields. No layer/camera/geometry changes.

## Dimension identity (D2, 2026-11-22)

Light frames (DA3a, 2026-11-24): the frame URL of a token or light name comes from `LIGHT_FRAME_URLS` in `render/light.ts` (was `render/rarity.ts` before DA3b), keyed by the engine light id of the `DIMENSIONS` record; colours are the record's `light.color`. Do not add a second light table in a layer.

The exceptional token family/light tone is ALIEN (`alien`, `alien-unique`), replacing God Executor. Keep the existing red frame asset. Render tokens from their own family/identity, not their generic catalogue key. Saved legacy family normalization belongs to the engine token reader.

Sprite fallback (DA4, 2026-11-24): `tokenSpriteUrl` is the engine `resolveTokenSprite(manifest, token)`. Never read `token.sprite` to draw: it is `null` for a fallback and absent on a unique. The light comes from the token itself. Do not write another fallback in a layer.

## Move preview look (D2c-2, 2026-11-25)

Colour and outline come from the pure `movePreviewStyle({ reachable, effort })` (`layers/move-preview-style.ts`); an effort step has the reachable colour plus the dashes of `dashedHexOutline` (Pixi has no dashed stroke). The battle board always passes `effort: false`.
