import { describe, expect, it } from 'vitest';
import type HexMapModel from '../map/models/hex-map-model';
import { CAVE_MODEL } from '../content/boards/models/cave';
import { BOARD_COLUMNS, BOARD_ROWS } from './board-size';
import { LOCATION_KEYS } from '../registry/location-key';
import { MapRegistry } from '../registry/world-map-registry';
import { runBoardPipeline } from '../board-setup/pipeline/run-board-pipeline';

const SEEDS = 500;
const STATIC_KEYS = LOCATION_KEYS.filter((key) => MapRegistry.get(key).boardKind === 'STATIC');

function cornerContents(map: HexMapModel): string[] {
  const corners = [
    [0, 0],
    [BOARD_COLUMNS - 1, 0],
    [0, BOARD_ROWS - 1],
    [BOARD_COLUMNS - 1, BOARD_ROWS - 1],
  ];
  return corners.map(([columnIndex, rowIndex]) => {
    const tile = map.cells.find(
      ({ coordinates }) =>
        coordinates.columnIndex === columnIndex && coordinates.rowIndex === rowIndex,
    );
    return tile?.cellType ?? 'void';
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
      'aurora',
    ]);
  });

  it.each(STATIC_KEYS)(
    'REQ-BOARD-002 %s has void, water or mountain in all 4 frame corners',
    (key) => {
      const { map } = MapRegistry.get(key).create({
        boardId: 'test',
        seed: 'corners',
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
        mapId: 'cave',
        seed,
      });
      for (const corner of cornerContents(map)) {
        expect(['void', 'water'], seed).toContain(corner);
      }
    }
  });
});
