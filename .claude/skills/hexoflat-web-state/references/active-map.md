# Active map and tool input

## Dev board editor (WB-1h)

- Gameplay mounts the editor through DEV-guarded dynamic imports of `dev-board-bridge.ts`. Static editing starts with a fresh copy of the drawing. Recipe preview uses the draft cells and their placements.
- The dev panel reads measurements from the live snapshot only while its `boardId` matches the held board. Count revealed passable terrain separately from targets in the server's `reach` tree.

## Quest tool input (WB-1c)

- The world canvas uses `useHexBoard` for cells, fog, hero, movement, and path preview. Commit `13cc4c61` removed the tool ring from the world board. The ring returns with the tool token group.
- **The wheel listens on the board only (WHEEL-1, 2026-11-17).** `useHexBoardInput` requires `surface: Ref<HTMLElement | null>` (the board element that also holds its DOM overlays); the listener is added there on mount and removed on unmount, never on `window`, so the wheel over the right panel scrolls it and never cycles the hand. A new board passes its root.

## Destination dispatch (2026-11-15)

Map action destinations flow through `knowledge-controller.ts`; do not add Treasure Map key checks. `object-transition-controller.ts` guards pending interactions per hero/map and adapts quest outcomes to normal hex-action results. `sendQuestCommand` captures session epoch and accepts a current-context predicate; guard before transport and before projection/loot application. `useQuestMapRoute` synchronizes active runs to `/world/treasure-seeker-map` without treating it as a registered ServerWorld location.

## Active-map ownership (2026-11-15)

`useActiveMapContext` is a read adapter over battle, quest and world projections (in that priority). Quest tool activation uses the active quest position. The quest field supplies its position and input guards directly to `useHexBoardInput`; quest hover reads its `objectAt`. Only the quest variant exposes `objectAt`. Battle hover uses its own projection. Battle positions are already board frame offsets (T4b-1), the same as the renderer. Keep game rules in the engine.

`gameplay-board-host.vue` clears the quest hand and hover on board changes. Quest entrance associations live in the served world's `questEntrances` namespace, not base hexobjects or a new Pinia field. `serverWorldJson` preserves cached bindings only for the same map ID.
