import { CONTENT } from '../content/content-map';
import { contentKey } from '../content/content-keys';
import type { EDimension } from '../dimensions/dimensions';
import type { StaticBoardDrawing } from '../content/boards/schemas';
import { dimensionRelationViolation } from '../dimensions/relation';
import type { THexobjectKey } from '../registry/hexobjects-registry';

export interface BoardPlacementScope {
  id: string;
  dimension: EDimension;
}

export function assertBoardPlacement(recipe: BoardPlacementScope, key: THexobjectKey): void {
  const violation = dimensionRelationViolation(
    `recipe:${recipe.id}`,
    'place',
    key,
    CONTENT[key],
    recipe.dimension,
  );
  if (violation) throw new Error(violation);
}

export function assertDrawingDimension(
  recipe: BoardPlacementScope,
  drawing: StaticBoardDrawing,
): void {
  if (drawing.dimension !== recipe.dimension)
    throw new Error(
      `recipe:${recipe.id}: draw ${drawing.id} in ${recipe.dimension}; drawing belongs to ${drawing.dimension}`,
    );
  for (const entry of Object.values(drawing.legend))
    assertBoardPlacement(recipe, contentKey(entry.hexobjectKey));
}
