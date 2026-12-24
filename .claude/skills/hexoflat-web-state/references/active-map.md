# Active map and tool input

## Dev board editor (WB-1h)

- Gameplay mounts the editor through DEV-guarded dynamic imports of `dev-board-bridge.ts`. Static editing starts with a fresh copy of the drawing. Recipe preview uses the draft cells and their placements.
- The dev panel reads measurements from the live snapshot only while its `boardId` matches the held board. Count revealed passable terrain separately from targets in the server's `reach` tree.

## Quest tool input (WB-1c)

- The world canvas uses `useHexBoard` for cells, fog, hero, movement, and path preview. The tool hex is a DOM overlay over it (next section).
- **The wheel listens on the board only (WHEEL-1, 2026-11-17).** `useHexBoardInput` requires `surface: Ref<HTMLElement | null>` (the board element that also holds its DOM overlays); the listener is added there on mount and removed on unmount, never on `window`, so the wheel over the right panel scrolls it and never cycles the hand. A new board passes its root.

## Tool ring on the world board (TOOL-3b)

- `tool-ring/tool-ring.ts` knows only a board (`hero`, `cells`, `tools`, `tokens`), a flag `inputAllowed` and `send`. It keeps the wanted place and shows it at once; the settle loop sends one command at a time and the latest wish wins. After any refusal `send` awaits `world.refetchWorld()`, and the ring shows the fresh snapshot; there is no case per code. It has four actions: `takeNext(near)`, `place(toolId)`, `aim(cell)`, `putBack()`.
- `composables/use-map-tool-ring.ts` is the only connection to the game: snapshot, blockers, `sendWorldCommand`, banner refusals, Escape. ESLint forbids game imports in `tool-ring/` and ring imports in the walk and the renderer (REQ-TOOL-38).
- The dev toggle `toolRingEnabled` (ui-settings-store) is read only in `use-map-tool-ring.ts`. `useSwitchableRing` creates and removes the real ring; consumers always inject the same `ToolRing`, which is empty when the ring is off. Outside dev mode the ring is always on (REQ-TOOL-51..56).
- A new tool kind needs no change in `tool-ring/`: it comes in the snapshot `tools`.
- While a tool is out, `clickCell` in `world-map-board.vue` gives the click to the ring. After put back, a click waits for `ring.settled()`, so `TOOL_RETURN` reaches the server before `WORLD_MOVE_TO`.
- Escape closes one thing: an open panel, overlay, item details or drag first, then the tool. An open Inventory does not own Escape. A taken tool closes an open effort question (`use-map-tool-ring.ts`, REQ-TOOL-44).
- `updateBoardSnapshot` applies `tokenEvents` only for ids in `tools`. `useHexBoard` leaves those ids out of the token layer, so the tool is drawn once.
- USE is in `equip-token.vue` and shows on hover, focus or tap. It hides with `v-show`: when Chromium removes a hovered button it fires `mouseenter` on the parent again, and USE would reopen. A click on the hand itself sends nothing.

## Destination dispatch (2026-11-15)

Map action destinations flow through `knowledge-controller.ts`; do not add Treasure Map key checks. `object-transition-controller.ts` guards pending interactions per hero/map and adapts quest outcomes to normal hex-action results. `sendQuestCommand` captures session epoch and accepts a current-context predicate; guard before transport and before projection/loot application. `useQuestMapRoute` synchronizes active runs to `/world/treasure-seeker-map` without treating it as a registered ServerWorld location.

## Active-map ownership (2026-11-15)

`useActiveMapContext` is a read adapter over battle, quest and world projections (in that priority). Quest tool activation uses the active quest position. The quest field supplies its position and input guards directly to `useHexBoardInput`; quest hover reads its `objectAt`. Only the quest variant exposes `objectAt`. Battle hover uses its own projection. Battle positions are already board frame offsets (T4b-1), the same as the renderer. Keep game rules in the engine.

Quest entrance associations live in the served world's `questEntrances` namespace, not base hexobjects or a new Pinia field. `serverWorldJson` preserves cached bindings only for the same map ID.
