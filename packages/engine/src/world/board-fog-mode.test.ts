import { describe, expect, it } from 'vitest';
import { FOG_NONE_DRAWING, FOG_NONE_RECIPE } from '../boards/fog-none-fixtures';
import { prepareBoardRecipe } from '../boards/pipeline/prepare-board-recipe';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { STATIC_DRAWINGS } from '../content/boards';
import { DELVE_ENTRY_MODEL } from '../content/boards/models/delve-entry';
import { RecipeSchema } from '../content/boards/recipe-schema';
import { staticRecipe } from '../content/boards/recipes/static-recipe';
import { validateBoardContent } from '../content/boards/validate-board-content';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { coordinateKey } from '../utils/hex-utils';
import { projectWorldForClient } from './client-projection';
import { buildServerWorld, serializeWorld, type ServerWorld } from './server-world';
import { testGame } from './game-boards-test-setup';
import { servedHidden, servedTop } from './served-tile-test-setup';

const HERO = 'hero-none';
const SEED = 'fog-none-seed';
const ENTRY_PARAMS = { tier: 1 };

function noneWorld(): ServerWorld {
  return buildServerWorld(
    {
      locationKey: 'cave',
      mapId: 'fog-none-map',
      worldSeed: SEED,
      recipe: FOG_NONE_RECIPE,
      heroId: HERO,
      sight: NO_GEAR,
    },
    runBoardPipeline(FOG_NONE_RECIPE, {
      boardId: FOG_NONE_RECIPE.id,
      seed: SEED,
      params: ENTRY_PARAMS,
      game: testGame(),
    }),
  );
}

describe('C3 a board with fog NONE is revealed in full on build', () => {
  it.skip('REQ-GEN-FOG-07 every cell of a NONE recipe reaches the player with full data', () => {
    const world = noneWorld();
    const raw = serializeWorld(world);
    expect(raw.map.tiles.every((tile) => tile.isRevealed)).toBe(true);
    const player = projectWorldForClient(raw, 'PLAYER');
    expect(player.map).toEqual(projectWorldForClient(raw, 'DEV_WHOLE_BOARD').map);
    expect(player.map.tiles.filter((tile) => servedTop(tile)).length).toBe(
      raw.map.tiles.filter((tile) => servedTop(tile)).length,
    );
  });

  it.skip('REQ-GEN-FOG-10 a hidden object stays cut on a NONE board', () => {
    const raw = serializeWorld(noneWorld());
    const hidden = raw.map.tiles.filter((tile) => servedHidden(tile));
    expect(hidden.length).toBeGreaterThan(0);
    const player = projectWorldForClient(raw, 'PLAYER');
    expect(player.map.tiles.some((tile) => 'hiddenObject' in tile)).toBe(false);
    for (const tile of hidden) {
      const at = coordinateKey(tile.coordinates!);
      const seen = player.map.tiles.find((cell) => coordinateKey(cell.coordinates!) === at);
      expect(servedTop(seen)?.id).toBe(servedTop(tile)!.id);
      expect(JSON.stringify(seen)).not.toContain(servedHidden(tile)!.hexobjectKey);
    }
  });

  it('a NONE drawing gives its static recipe fog NONE and the built board is revealed', () => {
    const recipe = staticRecipe(FOG_NONE_DRAWING);
    expect(RecipeSchema.parse(recipe).fog).toBe('NONE');
    const { map } = runBoardPipeline(recipe, { boardId: recipe.id, seed: '', game: testGame() });
    expect(map.fogPolicy).toBe('ALL_REVEALED');
  });

  it('a recipe or drawing without fog keeps SIGHT', () => {
    expect(RecipeSchema.parse({ ...DELVE_ENTRY_MODEL, fog: undefined }).fog).toBe('SIGHT');
    expect(
      runBoardPipeline(DELVE_ENTRY_MODEL, {
        boardId: DELVE_ENTRY_MODEL.id,
        seed: SEED,
        params: ENTRY_PARAMS,
        game: testGame(),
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
