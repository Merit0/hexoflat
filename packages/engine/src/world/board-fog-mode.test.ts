import { testGame } from './game-boards-test-setup';
import { teleportHero } from './hero-presence-test-setup';
import { reloadedWorld } from './saved-board-test-setup';
import { catalogueBoardSource, openBoard, type BoardSource } from './open-board';
import { exploredKeysOf } from './exploration-test-setup';
import { describe, expect, it } from 'vitest';
import { FOG_NONE_DRAWING, FOG_NONE_RECIPE } from './fog-none-test-setup';
import { prepareBoardRecipe } from '../board-setup/pipeline/prepare-board-recipe';
import { STATIC_DRAWINGS } from '../content/boards';
import { DELVE_ENTRY_MODEL } from '../content/boards/models/delve-entry';
import { RecipeSchema, type BoardRecipeInput } from '../content/boards/recipe-schema';
import { staticRecipe } from '../content/boards/recipes/static-recipe';
import { validateBoardContent } from '../content/boards/validate-board-content';
import { NO_GEAR } from './hero-sight-test-setup';
import { projectWorldForClient } from './client-projection';
import { LOCATION_KEYS, type LocationKey } from '../registry/location-key';
import { buildServerWorld, type ServerWorld } from './server-world';

const SEED = 'fog-none-seed';
const ENTRY_PARAMS = { tier: 1 };

const opened = (source: BoardSource) =>
  openBoard(source, { heroId: 'hero-1', sight: NO_GEAR, game: testGame() });

const openedRecipe = (recipe: BoardRecipeInput, locationKey: LocationKey = 'cave') =>
  opened({ kind: 'RECIPE', locationKey, mapId: 'fog-board', worldSeed: SEED, recipe });

function noneWorld(): ServerWorld {
  return opened({
    kind: 'RECIPE',
    locationKey: 'cave',
    mapId: FOG_NONE_RECIPE.id,
    worldSeed: SEED,
    recipe: FOG_NONE_RECIPE,
    params: ENTRY_PARAMS,
  });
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
    const { map } = openedRecipe(recipe, 'silesia-south');
    expect(exploredKeysOf(map).size).toBe(map.cells.length);
  });

  it('a recipe or drawing without fog keeps SIGHT', () => {
    expect(RecipeSchema.parse({ ...DELVE_ENTRY_MODEL, fog: undefined }).fog).toBe('SIGHT');
    const { map } = openedRecipe({ ...DELVE_ENTRY_MODEL, fog: undefined });
    expect(exploredKeysOf(map).size).toBeLessThan(map.cells.length);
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

describe('REQ-BOARD-FOG-01 the fog policy sets the start of exploration', () => {
  const KNOWN_AT_START = {
    camping: [61, 61],
    silesia: [58, 302],
    'silesia-north': [68, 306],
    'silesia-west': [58, 306],
    'silesia-east': [70, 306],
    'silesia-south': [66, 306],
    aurora: [34, 228],
    cave: [7, 141],
  };

  it.each(LOCATION_KEYS)('REQ-BOARD-FOG-01 %s starts with the same known cells', (key) => {
    const { map } = opened(catalogueBoardSource(key, `${key}-1`, 'seed'));

    expect([exploredKeysOf(map).size, map.cells.length]).toEqual(KNOWN_AT_START[key]);
  });

  it('REQ-BOARD-FOG-01 the types refuse a world without a fog policy', () => {
    // @ts-expect-error REQ-BOARD-FOG-01
    const input: Parameters<typeof buildServerWorld>[0] = {
      locationKey: 'cave',
      worldSeed: SEED,
      sight: NO_GEAR,
      background: FOG_NONE_RECIPE.background,
    };

    expect(input).not.toHaveProperty('fogPolicy');
  });
});

describe('REQ-BOARD-FOG-02 a restore keeps what the hero has explored', () => {
  it.each([
    ['silesia', { columnIndex: 13, rowIndex: 12 }],
    ['cave', { columnIndex: 9, rowIndex: 9 }],
  ] as const)('REQ-BOARD-FOG-02 %s restores the same explored cells', (key, target) => {
    const world = opened(catalogueBoardSource(key, `${key}-1`, 'seed'));
    const atStart = exploredKeysOf(world.map);
    teleportHero(world, target);
    const explored = exploredKeysOf(world.map);

    const restored = reloadedWorld(world);

    expect(explored.size).toBeGreaterThan(atStart.size);
    expect(exploredKeysOf(restored.map)).toEqual(explored);
  });
});
