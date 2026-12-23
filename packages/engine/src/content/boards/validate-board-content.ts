import { assertDrawingDimension } from '../../board-setup/board-dimension';
import { StaticBoardDrawingSchema } from './schemas';
import { prepareBoardRecipe } from '../../board-setup/pipeline/prepare-board-recipe';
import { BOARD_ATLAS, BoardAtlasSchema, assertAtlasExits } from './atlas';
import { assertCatalogueConnectors } from './board-connectors';
import { STATIC_DRAWINGS, type StaticBoardDrawing } from './index';
import { assertDrawingSchemas } from './drawing-legend';
import { BOARD_CATALOGUE } from './board-catalogue';
import { runBoardPipeline } from '../../board-setup/pipeline/run-board-pipeline';
import { staticRecipe } from './recipes/static-recipe';
import { assertExitsStandable } from '../../world/walled-in-gates';
import { assertTransitionContracts } from './validate-transitions';

export function validateBoardContent(
  drawings: readonly StaticBoardDrawing[] = STATIC_DRAWINGS,
): void {
  assertDrawingSchemas(drawings);
  const atlas = BoardAtlasSchema.safeParse(BOARD_ATLAS);
  if (!atlas.success) {
    throw new Error(`board atlas failed content schema validation:\n${atlas.error.message}`);
  }
  assertAtlasExits(drawings);
  assertTransitionContracts(undefined, drawings);
  for (const drawing of drawings) {
    const { id } = drawing;
    const { map } = runBoardPipeline(staticRecipe(drawing), { boardId: id, mapId: id, seed: '' });
    assertExitsStandable(map, id);
    assertCatalogueConnectors(map);
  }
  for (const { recipe } of Object.values(BOARD_CATALOGUE)) {
    const { recipe: parsed } = prepareBoardRecipe(recipe);
    for (const piece of parsed.stages.form) {
      if (piece.kind === 'drawing')
        assertDrawingDimension(parsed, StaticBoardDrawingSchema.parse(piece.drawing));
    }
  }
}
