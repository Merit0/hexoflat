const SAVED_FOG: Readonly<Record<string, string>> = { FOG: 'SIGHT', ALL_REVEALED: 'NONE' };

type StoredRecipe = Record<string, unknown> & { fog?: unknown };
export function upcastSavedRecipeFog<T extends StoredRecipe>(recipe: T): T {
  const fog = typeof recipe.fog === 'string' ? SAVED_FOG[recipe.fog] : undefined;
  return fog ? { ...recipe, fog } : recipe;
}
