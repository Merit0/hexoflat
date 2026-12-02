const SAVED_FOG: Readonly<Record<string, string>> = { FOG: 'SIGHT', ALL_REVEALED: 'NONE' };

type StoredRecipe = Record<string, unknown> & { fog?: unknown };
type StoredBoard = Record<string, unknown> & { recipe: StoredRecipe };
type StoredRecord = Record<string, unknown> & {
  generation?: Record<string, unknown> & { boards: Record<string, StoredBoard> };
};

export function upcastSavedRecipeFog<T extends StoredRecipe>(recipe: T): T {
  const fog = typeof recipe.fog === 'string' ? SAVED_FOG[recipe.fog] : undefined;
  return fog ? { ...recipe, fog } : recipe;
}

function upcastRecord(record: StoredRecord): StoredRecord {
  const { generation } = record;
  if (!generation) return record;
  const boards = Object.fromEntries(
    Object.entries(generation.boards).map(([kind, board]) => [
      kind,
      { ...board, recipe: upcastSavedRecipeFog(board.recipe) },
    ]),
  );
  return { ...record, generation: { ...generation, boards } };
}

export function upcastGenerationFog(progress: Record<string, unknown>): Record<string, unknown> {
  const delves = progress.delves as { records: Record<string, StoredRecord> } | undefined;
  if (!delves) return progress;
  const records = Object.fromEntries(
    Object.entries(delves.records).map(([id, record]) => [id, upcastRecord(record)]),
  );
  return { ...progress, delves: { ...delves, records } };
}
