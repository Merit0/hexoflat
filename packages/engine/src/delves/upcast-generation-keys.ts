type StoredPiece = Record<string, unknown> & { kind?: unknown };
type StoredRecipe = Record<string, unknown> & { stages?: Record<string, StoredPiece[]> };
const IMPLIED_PIECE_KEYS: Readonly<Record<string, { field: string; key: string }>> = {
  wall: { field: 'hexobject', key: 'stone-wall' },
  descent: { field: 'hexobject', key: 'delve-descent' },
  'delve-treasure': { field: 'chest', key: 'chest' },
};

const IMPLIED_ROSTER = {
  spacing: 3,
  place: [
    { squad: 'skeleton-pack', spot: 'deep', minSteps: 3, guardsChest: true },
    { squad: 'lone-skeleton', spot: 'dead-end', minSteps: 3 },
  ],
};

function withPieceKey(piece: StoredPiece): StoredPiece {
  const implied = typeof piece.kind === 'string' ? IMPLIED_PIECE_KEYS[piece.kind] : undefined;
  if (!implied || piece[implied.field] !== undefined) return piece;
  return { ...piece, [implied.field]: implied.key };
}

export function upcastSavedRecipeKeys<T extends StoredRecipe>(recipe: T): T {
  if (!recipe.stages) return recipe;
  const stages = Object.fromEntries(
    Object.entries(recipe.stages).map(([stage, pieces]) => [stage, pieces.map(withPieceKey)]),
  );
  return { ...recipe, stages };
}

export function upcastSavedBoardParams(
  recipe: StoredRecipe,
  params: Record<string, unknown>,
  pipelineVersion: number,
): Record<string, unknown> {
  const treasure = recipe.stages?.objects?.some(({ kind }) => kind === 'delve-treasure');
  if (!treasure || (pipelineVersion > 1 && params.delveRoster !== undefined)) return params;
  return { ...params, delveRoster: structuredClone(IMPLIED_ROSTER) };
}
