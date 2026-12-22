import { inTestGame } from './game-boards-test-setup';
import { exploredKeysOf } from './exploration-test-setup';
import { describe, expect, it } from 'vitest';
import { FOG_NONE_DRAWING, FOG_NONE_RECIPE } from './fog-none-test-setup';
import { prepareBoardRecipe } from '../board-setup/pipeline/prepare-board-recipe';
import { runBoardPipeline } from '../board-setup/pipeline/run-board-pipeline';
import { STATIC_DRAWINGS } from '../content/boards';
import { DELVE_ENTRY_MODEL } from '../content/boards/models/delve-entry';
import { RecipeSchema } from '../content/boards/recipe-schema';
import { staticRecipe } from '../content/boards/recipes/static-recipe';
import { validateBoardContent } from '../content/boards/validate-board-content';
import { NO_GEAR } from './hero-sight-test-setup';
import { projectWorldForClient } from './client-projection';
import { buildServerWorld, type ServerWorld } from './server-world';
const SEED = 'fog-none-seed';
const ENTRY_PARAMS = { tier: 1 };

function noneWorld(): ServerWorld {
  return buildServerWorld(
    {
      locationKey: 'cave',
      worldSeed: SEED,
      sight: NO_GEAR,
    },
    inTestGame(
      runBoardPipeline(FOG_NONE_RECIPE, {
        boardId: FOG_NONE_RECIPE.id,
        mapId: 'cave',
        seed: SEED,
        params: ENTRY_PARAMS,
      }),
    ),
  );
}

describe('C3 a board with fog NONE is revealed in full on build', () => {
  it('REQ-GEN-FOG-07 every cell of a NONE recipe reaches the player with full data', () => {
    const world = noneWorld();
    expect(exploredKeysOf(world.map).size).toBe(world.map.cells.length);
    const player = projectWorldForClient(world, 'PLAYER');
    expect(player.cells).toEqual(projectWorldForClient(world, 'DEV_WHOLE_BOARD').cells);
    expect(player.cells.every(({ kind }) => kind === 'revealed')).toBe(true);
  });

  it('a NONE drawing gives its static recipe fog NONE and the built board is revealed', () => {
    const recipe = staticRecipe(FOG_NONE_DRAWING);
    expect(RecipeSchema.parse(recipe).fog).toBe('NONE');
    const { map } = runBoardPipeline(recipe, { boardId: recipe.id, mapId: recipe.id, seed: '' });
    expect(map.fogPolicy).toBe('ALL_REVEALED');
  });

  it('a recipe or drawing without fog keeps SIGHT', () => {
    expect(RecipeSchema.parse({ ...DELVE_ENTRY_MODEL, fog: undefined }).fog).toBe('SIGHT');
    expect(
      runBoardPipeline(DELVE_ENTRY_MODEL, {
        boardId: DELVE_ENTRY_MODEL.id,
        mapId: 'cave',
        seed: SEED,
        params: ENTRY_PARAMS,
      }).map.fogPolicy,
    ).toBe('FOG');
  });
});

describe('REQ-GEN-FOG-09 an unknown fog value fails content load', () => {
  it('a recipe with an unknown fog value is refused', () => {
    expect(() => prepareBoardRecipe({ ...DELVE_ENTRY_MODEL, fog: 'MIST' as never })).toThrow();
    expect(RecipeSchema.safeParse({ ...DELVE_ENTRY_MODEL, fog: 'FOG' }).success).toBe(false);
  });

  it('a drawing with an unknown fog value is refused', () => {
    const drawing = { ...FOG_NONE_DRAWING, fog: 'MIST' as never };
    expect(() => validateBoardContent([...STATIC_DRAWINGS, drawing])).toThrow(/fog/);
    expect(() => validateBoardContent()).not.toThrow();
  });
});
