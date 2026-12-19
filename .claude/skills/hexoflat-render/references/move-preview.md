# Move preview

## World hover (MOVE-c2)

`useHexBoard` reads the hovered revealed cell and follows its server `reach.via` chain with `pathOf`. It feeds the shared move preview layer the path, localized cost label and affordability color. The layer clears during playback, when battle opens or when the hovered cell has no reach entry.

## Move preview look (D2c-2, 2026-11-25)

Colour and outline come from the pure `movePreviewStyle({ reachable, effort })` (`layers/move-preview-style.ts`); an effort step has the reachable colour plus the dashes of `dashedHexOutline` (Pixi has no dashed stroke). The battle board always passes `effort: false`.
