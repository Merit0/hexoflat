import { describe, expect, it } from 'vitest';
import { MapRegistry } from '../registry/world-map-registry';
import { CAVE_MODEL } from '../content/boards/models/cave';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { isTerrainPassable } from '../boards/terrain';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { testGame } from '../world/game-boards-test-setup';
import { tokenIdOn, tokenOn } from '../world/token-commands';

const SEEDS = 200;

function chestRooms(seed: string) {
  const built = runBoardPipeline(CAVE_MODEL, { boardId: CAVE_MODEL.id, seed, game: testGame() });
  const byKey = new Map(built.map.cells.map((tile) => [coordinateKey(tile.coordinates), tile]));
  const chests = built.map.cells.filter(
    (tile) => tokenOn(built.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.CHEST,
  );
  return chests.map((chest) => ({
    free: getHexNeighbors(chest.coordinates).filter((coord) => {
      const tile = byKey.get(coordinateKey(coord));
      return !!tile && isTerrainPassable(tile.terrain) && tokenIdOn(built.map, tile) === null;
    }).length,
  }));
}

describe('the cave chest today (characterization, REQ-LOOT-054)', () => {
  it.skip('has exactly one chest per cave', () => {
    for (let i = 0; i < SEEDS; i += 1) {
      expect(chestRooms(`room-${i}`)).toHaveLength(1);
    }
  });
});

describe('the cave chest after the generator rule (REQ-LOOT-064)', () => {
  it.skip('has at least three passable neighbours without objects on 200 real boards', () => {
    for (let i = 0; i < SEEDS; i += 1) {
      const { map } = MapRegistry.get('cave').create({
        boardId: 'test',
        seed: `real-${i}`,
        game: testGame(),
      });
      const byKey = new Map(map.cells.map((tile) => [coordinateKey(tile.coordinates), tile]));
      const chests = map.cells.filter(
        (t) => tokenOn(map, t)?.hexobjectKey === HEXOBJECT_KEYS.CHEST,
      );
      expect(chests).toHaveLength(1);
      const open = getHexNeighbors(chests[0].coordinates).filter((coord) => {
        const tile = byKey.get(coordinateKey(coord));
        return !!tile && isTerrainPassable(tile.terrain) && tokenIdOn(map, tile) === null;
      });
      expect(open.length).toBeGreaterThanOrEqual(3);
    }
  });
});
