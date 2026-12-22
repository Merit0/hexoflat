import { exploredKeysOf, isExplored } from '../world/exploration-test-setup';
import { RecipeSchema } from '../content/boards/recipe-schema';
import { describe, expect, it } from 'vitest';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { CAVE_MODEL } from '../content/boards/models/cave';
import { BOARD_CATALOGUE } from '../content/boards/board-catalogue';
import { CAMPING_BOARD } from '../content/boards/static/camping';
import type { StaticBoardDrawing } from '../content/boards/schemas';
import { sha256Hex } from '../utils/hash/sha256';
import { createServerWorld } from '../world/hero-presence-test-setup';
import { isTerrainAlwaysVisible } from '../boards/terrain';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { testGame } from '../world/game-boards-test-setup';

describe('one fog rule for every board', () => {
  it('uses plain FOG on the world and the cave, and shows only the camp in full', () => {
    expect(CAVE_MODEL.fog).toBe('SIGHT');
    expect(RecipeSchema.parse(BOARD_CATALOGUE.silesia.recipe).fog).toBe('SIGHT');
    expect(RecipeSchema.parse(BOARD_CATALOGUE['silesia-north'].recipe).fog).toBe('SIGHT');
    expect(CAMPING_BOARD.fog).toBe('NONE');
    expect(BOARD_CATALOGUE.camping.recipe.fog).toBe(CAMPING_BOARD.fog);
  });

  it('REQ-BOARD-014 camp opens fully revealed with its existing drawing hash', () => {
    const { map, descriptor } = createServerWorld(
      'camping',
      'camping',
      '',
      'hero',
      NO_GEAR,
      testGame(),
    );
    const layout: StaticBoardDrawing = { ...CAMPING_BOARD };
    delete layout.fog;
    expect(map.cells.every((tile) => isExplored(map, tile.coordinates))).toBe(true);
    expect(descriptor).toMatchObject({ drawingHash: sha256Hex(JSON.stringify(layout)) });
  });

  it('opens only the hero hex and its six neighbours in every generated cave', () => {
    for (let i = 0; i < 40; i += 1) {
      const world = createServerWorld('cave', 'cave', `fog-${i}`, 'hero', NO_GEAR, testGame());
      const allowed = new Set([
        ...world.map.cells
          .filter(({ cellType }) => isTerrainAlwaysVisible(cellType))
          .map(({ coordinates }) => coordinateKey(coordinates)),
        ...[world.returnHex!, ...getHexNeighbors(world.returnHex!)].map(coordinateKey),
      ]);
      for (const key of exploredKeysOf(world.map)) expect(allowed.has(key), `seed ${i}`).toBe(true);
    }
  });
});
