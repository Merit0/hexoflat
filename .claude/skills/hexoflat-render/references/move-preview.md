# Move preview

## Move preview look (D2c-2, 2026-11-25)

Colour and outline come from the pure `movePreviewStyle({ reachable, effort })` (`layers/move-preview-style.ts`); an effort step has the reachable colour plus the dashes of `dashedHexOutline` (Pixi has no dashed stroke). The battle board always passes `effort: false`.
