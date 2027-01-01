# Board apps, tweens, tickers

## One active gameplay renderer (2026-11-15)

`hex-world-map.vue` is the persistent shell. `gameplay-board-host.vue` uses exclusive `v-if` branches for world (`world-map-board.vue`), quest and battle. Never keep a hidden world canvas mounted beneath another board. Each renderer disposes its Pixi app, listeners and effects on unmount. The world camera takes the persistent stage element to preserve pane sizing. Test hooks obtain world camera/readiness through the host. `ActiveBoardComponent` asserts one canvas in browser transitions.

## Board app lifecycle and shared-ticker animations (2026-11-16)

- **Quest and battle boards start Pixi only through `useObservedBoardApp`** (`render/use-observed-board-app.ts`): a `starting` guard so a `ResizeObserver` callback during `app.init` or texture preload never creates a second `Application` on the same canvas, the latest pane size goes to `onStart`, an app that finishes after unmount is destroyed, and `onDispose` (layers, e2e probe) runs before `app.destroy()`. Pass preloads as `prepare` and a `source` label. A start that throws (`createHexBoardApp` or `prepare`) destroys the created app, logs `[board] <source> failed to start`, calls the optional `onError`, and the board never starts again (no second app on a later resize; MAPFIX-6). Never add another `if (pixi) fit() else start()` copy. The world board keeps its own `onMounted` start (pane polling in `useBoardCamera`). Tests: `use-observed-board-app.test.ts`.
- **A layer that runs a tween on `Ticker.shared` must cancel it in `destroy()` and before replacing it.** A destroyed Pixi `Container` has `position === null`; a frame that still touches it throws, the handler never removes itself, and every later `Ticker.shared` listener (hero walk tween, portal tweens, loot flights) stops running, which also leaves `portalFxBusy` stuck and blocks walking. Follow-ups are in `docs/architecture/map-architecture-improvement-plan.md`.
- **Nothing from a board survives its unmount (MAPFIX-3, 2026-11-16).** `runTween` catches a throwing frame (removes its handler, settles `done`, logs once); every shared-ticker tween should go through it (`token-layer.playWalk` does). Portal holds are tokens with tracked timers, cleared by the board's `registerPortalFx` unregister. Every board dispose calls `finishLootFlights()` (battle: `graveFlights.cancel()`). A new module-level timer or busy flag driven by a board must be reset by that board's dispose; guard with a mount/unmount test like `use-hex-board.lifecycle.test.ts` (warm Vue up with `createApp(Board)` in `beforeAll`, or its devtools-hook timer counts as pending).
- **Ticker subscriptions go through one helper (MAPFIX-3b, 2026-11-17).** Never call `ticker.add`/`addOnce` (shared or app ticker) in `render/`; use `subscribeTicker(ticker, callback, { source, priority?, once?, onFailure? })` from `render/ticker-subscription.ts`, keep the returned unsubscribe as the owner's handle and null it in `onFailure`. A throwing callback is removed and logged once (`[ticker] <source> …`); every other listener keeps running. `render/ticker-guard.test.ts` enforces this (test files may still add raw listeners).

## Token flip (RT-3, 2026-12-29)

- `createTokenFlip(front, back, backReady)` borrows the two `HexToken` roots. A token root is clipped by its hex mask, so lift, body and shadow live in a container of the flip, not in the token.
- `token-layer.ts` starts the flip in `nodeOf` and gives the back root its place in the draw order in `endFlip`. Every exit (landing, removed token, other board, destroy) goes through `endFlip`; a new snapshot during the flip does not restart it.
- The front stays until the art of the back is loaded (`textureSettled`, at most 2 s).
- `faceScale` of a token is 0.7 for loot and 1 for the rest: the outline changes size during the turn. The body fades in and out because some art is transparent.
- `services/world/token-flips.ts` holds the tokens that turn now. The DOM reads it to hide actions and the hover card.

## Token stacks (RT-5b, 2026-12-30)

- The board is a strict top view. A stack looks the same as its top token: no edges, no offsets, no counter on the board.
- `services/world/token-stack.ts` is the one client definition of a stack: one cell, one `kind` (not the shown kind) and a content `stack.max` above 1. The board uses `coveredTokenIds`, the hover card uses `stackOf`.
- `coveredTokenIds` names a token when the token above it has the same face and shown kind; the token layer sets `visible = false` on it. The token below a turned or lifting top stays visible.
- `boardTokenCardOf` shows the stack size (`×5`) beside the title of a `FRONT`, and "Boulders beneath: n" on a `BACK`.
- `services/world/depleted-resources.ts` finds a harvested mountain: a revealed impassable cell with no token, whose terrain symbol lays a resource in the legend of the static drawing of its board. A generated board has no legend: its kind is `descriptor.params.boundaryKind`. The tiles layer draws the art of that kind as a part of the tile (`relief`) at 55% brightness (`DEPLETED_TINT`), never as a token.
- During a walk playback the depleted cells come from the source snapshot, because the tokens of a revealed cell arrive only at the end.

Block sides (2026-11-21): battle-tool-key identifies native shield tools through engine itemShieldBase; battle-overlay-model uses shieldCapacity for guarded foe decoys. BattleItem has no shieldCapacity field (T8-1). No layer/camera/geometry changes.
