# Active map and tool input

## Dev board editor (WB-1h)

- Gameplay mounts the editor through DEV-guarded dynamic imports of `dev-board-bridge.ts`. Static editing starts with a fresh copy of the drawing. Recipe preview uses the draft cells and their placements.
- The dev panel reads measurements from the live snapshot only while its `boardId` matches the held board. Count revealed passable terrain separately from targets in the server's `reach` tree.

## Quest tool input (WB-1c)

- The world canvas uses `useHexBoard` for cells, fog, hero, movement, and path preview. The tool hex is a DOM overlay over it (next section).
- **The wheel listens on the board only (WHEEL-1, 2026-11-17).** `useHexBoardInput` requires `surface: Ref<HTMLElement | null>` (the board element that also holds its DOM overlays); the listener is added there on mount and removed on unmount, never on `window`, so the wheel over the right panel scrolls it and never cycles the hand. A new board passes its root.

## Tool ring on the world board (TOOL-8)

- The ring is web state like the mouse pointer: it sends no request and nothing is saved (REQ-TOOL-57). `tool-ring/tool-ring.ts` knows only a board (`boardId`, `hero`, `cells`, `tools`) and a flag `inputAllowed`. It holds the tool and its cell, and empties at once when the board or the hero's cell changes. It has four actions: `takeNext(near)`, `place(toolId)`, `aim(cell)`, `putBack()`.
- `composables/use-map-tool-ring.ts` is the only connection to the game: snapshot, blockers, Escape. ESLint forbids game imports in `tool-ring/` and ring imports in the walk and the renderer (REQ-TOOL-38).
- The dev toggle `toolRingEnabled` (ui-settings-store) is read only in `use-map-tool-ring.ts`: when it is off, the ring gets no board and is empty. Outside dev mode the ring is always on (REQ-TOOL-51..53, 55).
- The ring keeps only the token id and the cell. Its `tools` are the two hand slots from `composables/use-hand-slots.ts`: per slot the equipped item with its own id, else the hand from the snapshot. `hero-equip-board.vue` draws the same value, and `world-map-board.vue` gives the hex the `itemLook` picture of the token with that id (REQ-TOOL-64..67). `use-map-tool-ring.ts` closes the ring when the slot of that token no longer holds it (taken off, replaced, covered, swapped); a change of only the other slot leaves the tool out. The ring does not check its id against `tools` and knows no slots (REQ-TOOL-60, 62, 67).
- A new tool kind needs no change in `tool-ring/`: it lies in a hand slot.
- While a tool is out, `clickCell` in `world-map-board.vue` gives the click to the ring, and the renderer gets the board with an empty `reach`, so no walk preview is drawn (REQ-TOOL-33).
- Escape closes one thing: an open panel, overlay, item details or drag first, then the tool. An open Inventory does not own Escape. A taken tool closes an open effort question (`use-map-tool-ring.ts`, REQ-TOOL-44).
- USE is in `equip-token.vue` and shows on hover, focus or tap. It hides with `v-show`: when Chromium removes a hovered button it fires `mouseenter` on the parent again, and USE would reopen. A click on the token itself puts nothing on the map.

## Destination dispatch (2026-11-15)

Map action destinations flow through `knowledge-controller.ts`; do not add Treasure Map key checks. `object-transition-controller.ts` guards pending interactions per hero/map and adapts quest outcomes to normal hex-action results. `sendQuestCommand` captures session epoch and accepts a current-context predicate; guard before transport and before projection/loot application. `useQuestMapRoute` synchronizes active runs to `/world/treasure-seeker-map` without treating it as a registered ServerWorld location.

## Active-map ownership (2026-11-15)

`useActiveMapContext` is a read adapter over battle, quest and world projections (in that priority). Quest tool activation uses the active quest position. The quest field supplies its position and input guards directly to `useHexBoardInput`; quest hover reads its `objectAt`. Only the quest variant exposes `objectAt`. Battle hover uses its own projection. Battle positions are already board frame offsets (T4b-1), the same as the renderer. Keep game rules in the engine.

Quest entrance associations live in the served world's `questEntrances` namespace, not base hexobjects or a new Pinia field. `serverWorldJson` preserves cached bindings only for the same map ID.
