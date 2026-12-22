import { EDimension } from '../../dimensions/dimensions';
import { describe, expect, it } from 'vitest';
import type { BoardRecipeInput } from '../../content/boards/recipe-schema';
import { BOARD_COLUMNS, BOARD_ROWS } from '../../boards/board-size';
import { coordinateKey } from '../../utils/hex-utils';
import { CAVE_MODEL } from '../../content/boards/models/cave';
import { floorKeys, neckWidths, regionFloorSizes } from './neck-width-test-setup';
import { runBoardPipeline, type PipelineBoard } from './run-board-pipeline';

const SEEDS = 500;

function caveShape(link: 'chain' | 'branch' | 'loop', count: number | [number, number] = [4, 5]) {
  return {
    id: 'blobs-probe',
    dimension: EDimension.UNDERWORLD,
    version: 1,
    kind: 'generated',
    frame: { columns: BOARD_COLUMNS, rows: BOARD_ROWS },
    background: '',
    fog: 'SIGHT',
    stages: {
      form: [{ kind: 'blobs', count, radius: 2, link }],
      bounds: [{ kind: 'wall', enclose: true }],
      checks: [{ kind: 'shape', minRegions: 4, minRegionHexes: 19 }],
    },
  } satisfies BoardRecipeInput;
}

function expectRoomsAndNecks(built: PipelineBoard, seed: string): void {
  expect(built.regions.length, seed).toBeGreaterThanOrEqual(4);
  for (const size of regionFloorSizes(built)) expect(size, seed).toBeGreaterThanOrEqual(19);
  for (const { link, width } of neckWidths(built)) {
    expect(width, `${seed} ${link}`).toBeGreaterThanOrEqual(1);
    expect(width, `${seed} ${link}`).toBeLessThanOrEqual(2);
  }
}

describe('FORM:blobs', () => {
  it.each(['chain', 'branch', 'loop'] as const)(
    `FORM:blobs %s keeps every region at 19+ passable hexes and every neck 1-2 hexes wide (REQ-BOARD-005) over ${SEEDS} seeds`,
    (link) => {
      for (let i = 0; i < SEEDS; i += 1) {
        const seed = `blobs-${link}-${i}`;
        expectRoomsAndNecks(
          runBoardPipeline(caveShape(link), { boardId: 'test', mapId: 'cave', seed }),
          seed,
        );
      }
    },
  );

  it(`CAVE_MODEL keeps every region at 19+ floor hexes and every neck 1-2 hexes wide (REQ-BOARD-005) over ${SEEDS} seeds`, () => {
    for (let i = 0; i < SEEDS; i += 1) {
      const seed = `cave-model-${i}`;
      expectRoomsAndNecks(
        runBoardPipeline(CAVE_MODEL, { boardId: CAVE_MODEL.id, mapId: 'cave', seed }),
        seed,
      );
    }
  });

  it('FORM:blobs loop always closes one loop or asks for another attempt', () => {
    for (let i = 0; i < SEEDS; i += 1) {
      const built = runBoardPipeline(caveShape('loop'), {
        boardId: 'test',
        mapId: 'cave',
        seed: `blobs-loop-${i}`,
      });
      expect(built.links.length, `blobs-loop-${i}`).toBe(built.regions.length);
    }
  });

  it.each(['chain', 'branch', 'loop'] as const)(
    'FORM:blobs %s builds 4+ connected regions of 19+ hexes with non-rectangular outline (REQ-BOARD-002, REQ-BOARD-005) over %i seeds'.replace(
      '%i',
      String(SEEDS),
    ),
    (link) => {
      for (let i = 0; i < SEEDS; i += 1) {
        const built = runBoardPipeline(caveShape(link), {
          boardId: 'test',
          mapId: 'cave',
          seed: `blobs-${link}-${i}`,
        });
        const tiles = built.map.cells;
        const floor = floorKeys(built);
        expect(floor.size).toBeGreaterThanOrEqual(4 * 19);
        expect(tiles.length).toBeLessThan(BOARD_COLUMNS * BOARD_ROWS);
        for (const tile of tiles) {
          const onEdge = tile.coordinates.columnIndex === 0 || tile.coordinates.rowIndex === 0;
          if (onEdge) expect(floor.has(coordinateKey(tile.coordinates))).toBe(false);
        }
      }
    },
  );

  it('FORM:blobs is deterministic for one seed and differs between seeds', () => {
    const first = runBoardPipeline(caveShape('branch'), {
      boardId: 'test',
      mapId: 'cave',
      seed: 'same',
    }).map.toJSON();
    const again = runBoardPipeline(caveShape('branch'), {
      boardId: 'test',
      mapId: 'cave',
      seed: 'same',
    }).map.toJSON();
    const other = runBoardPipeline(caveShape('branch'), {
      boardId: 'test',
      mapId: 'cave',
      seed: 'different',
    }).map.toJSON();
    expect(again).toEqual(first);
    expect(other).not.toEqual(first);
  });

  it('FORM:blobs link modes give chain / tree / tree-plus-loop graphs with one entry region', () => {
    for (let i = 0; i < 100; i += 1) {
      const seed = `modes-${i}`;
      const chain = runBoardPipeline(caveShape('chain', 4), {
        boardId: 'test',
        mapId: 'cave',
        seed,
      });
      const branch = runBoardPipeline(caveShape('branch', 4), {
        boardId: 'test',
        mapId: 'cave',
        seed,
      });
      const loop = runBoardPipeline(caveShape('loop', 4), { boardId: 'test', mapId: 'cave', seed });

      expect(chain.links).toHaveLength(3);
      expect(branch.links).toHaveLength(3);
      expect(loop.links).toHaveLength(4);

      for (const region of chain.regions) {
        const degree = chain.links.filter(
          (link) => link.from === region.id || link.to === region.id,
        ).length;
        expect(degree).toBeLessThanOrEqual(2);
      }
      for (const built of [chain, branch, loop]) {
        expect(built.regions.filter((region) => region.role === 'entry')).toHaveLength(1);
        expect(built.regions.some((region) => region.role === 'deep')).toBe(true);
      }
    }
  });

  it('FORM:blobs rejects a radius that cannot fit', () => {
    const recipe = caveShape('branch');
    recipe.stages.form = [{ kind: 'blobs', count: 4, radius: 9, link: 'branch' }] as never;
    expect(() =>
      runBoardPipeline(recipe, { boardId: recipe.id, mapId: 'cave', seed: 'x' }),
    ).toThrow();
  });
});
