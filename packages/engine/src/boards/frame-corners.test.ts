import { describe, expect, it } from 'vitest';
import type HexMapModel from '../map/models/hex-map-model';
import { CAVE_MODEL } from '../content/boards/models/cave';
import { LOCATION_KEYS } from '../registry/location-key';
import { MapRegistry } from '../registry/world-map-registry';
import { runBoardPipeline } from './pipeline/run-board-pipeline';
import { testGame } from '../world/game-boards-test-setup';
import { tokenOn } from '../world/token-commands';

const SEEDS = 500;
const STATIC_KEYS = LOCATION_KEYS.filter((key) => MapRegistry.get(key).boardKind === 'STATIC');

function cornerContents(map: HexMapModel): string[] {
  const corners = [
    [0, 0],
    [map.width - 1, 0],
    [0, map.height - 1],
    [map.width - 1, map.height - 1],
  ];
  return corners.map(([columnIndex, rowIndex]) => {
    const tile = map.tiles.find(
      ({ coordinates }) =>
        coordinates.columnIndex === columnIndex && coordinates.rowIndex === rowIndex,
    );
    if (!tile) return 'void';
    return tokenOn(map, tile)?.hexobjectKey ?? tile.terrain;
  });
}

describe('frame corners (REQ-BOARD-002)', () => {
  it('REQ-BOARD-002 covers every static board of the registry', () => {
    expect(STATIC_KEYS).toEqual([
      'camping',
      'silesia',
      'silesia-north',
      'silesia-west',
      'silesia-east',
      'silesia-south',
    ]);
  });

  it.each(STATIC_KEYS)(
    'REQ-BOARD-002 %s has void, water or mountain in all 4 frame corners',
    (key) => {
      const { map } = MapRegistry.get(key).create({
        boardId: 'test',
        seed: 'corners',
        game: testGame(),
      });
      for (const corner of cornerContents(map)) {
        expect(['void', 'water', 'mountain']).toContain(corner);
      }
    },
  );

  it(`REQ-BOARD-002 CAVE_MODEL has void or water in all 4 frame corners over ${SEEDS} seeds`, () => {
    for (let i = 0; i < SEEDS; i += 1) {
      const seed = `cave-corners-${i}`;
      const { map } = runBoardPipeline(CAVE_MODEL, {
        boardId: CAVE_MODEL.id,
        seed,
        game: testGame(),
      });
      for (const corner of cornerContents(map)) {
        expect(['void', 'water'], seed).toContain(corner);
      }
    }
  });
});
