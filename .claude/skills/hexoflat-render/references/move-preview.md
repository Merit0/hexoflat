# Move preview

## World hover (MOVE-c2)

`useHexBoard` looks up the hovered revealed cell in the validated reach tree and follows `via` with `pathOf`. It feeds the shared layer the path, localized cost label and affordability color. A free route (cost 0) shows the path without a cost badge. The empty tree returned by battle start clears the marker, as do playback and hovering a cell outside reach.

## Move preview look (D2c-2, 2026-11-25)

Colour and outline come from the pure `movePreviewStyle({ reachable, effort })` (`layers/move-preview-style.ts`); an effort step has the reachable colour plus the dashes of `dashedHexOutline` (Pixi has no dashed stroke). The battle board always passes `effort: false`.
