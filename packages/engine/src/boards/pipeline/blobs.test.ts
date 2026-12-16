import { EDimension } from '../../dimensions/dimensions';
import { describe, expect, it } from 'vitest';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import type { BoardRecipeInput } from '../../content/boards/recipe-schema';
import { BOARD_COLUMNS, BOARD_ROWS } from '../board-size';
import { getHexNeighbors, coordinateKey } from '../../utils/hex-utils';
import { CAVE_MODEL } from '../../content/boards/models/cave';
import { neckWidths, regionFloorSizes } from './neck-width-test-setup';
import {
  runBoardPipeline,
  type PipelineBoard,
  type RunBoardPipelineInput,
} from './run-board-pipeline';
import { testGame } from '../../world/game-boards-test-setup';
import { tokenOn } from '../../world/token-commands';
import type HexMapModel from '../../map/models/hex-map-model';
import type { HexTileModel } from '../../map/models/hex-tile-model';

function keyOn(map: HexMapModel, tile: HexTileModel) {
  return tokenOn(map, tile)?.hexobjectKey;
}

const runTestPipeline = (
  recipe: Parameters<typeof runBoardPipeline>[0],
  input: Omit<RunBoardPipelineInput, 'game'>,
) => runBoardPipeline(recipe, { ...input, game: testGame() });

const SEEDS = 500;

function caveShape(link: 'chain' | 'branch' | 'loop', count: number | [number, number] = [4, 5]) {
  return {
    id: 'blobs-probe',
    dimension: EDimension.UNDERWORLD,
    foreignPlacements: ['stone-wall', 'rock', 'chest', 'fireplace'],
    version: 1,
    kind: 'generated',
    frame: { columns: BOARD_COLUMNS, rows: BOARD_ROWS },
    background: '',
    fog: 'SIGHT',
    entryObject: HEXOBJECT_KEYS.CAVE_EXIT,
    stages: {
      form: [{ kind: 'blobs', count, radius: 2, link }],
      bounds: [{ kind: 'wall', enclose: true, hexobject: 'stone-wall' }],
      gates: [{ kind: 'entry' }],
      checks: [
        { kind: 'shape', minRegions: 4, minRegionHexes: 19 },
        { kind: 'reachable' },
        { kind: 'required' },
      ],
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
  it.skip.each(['chain', 'branch', 'loop'] as const)(
    `FORM:blobs %s keeps every region at 19+ passable hexes and every neck 1-2 hexes wide (REQ-BOARD-005) over ${SEEDS} seeds`,
    (link) => {
      for (let i = 0; i < SEEDS; i += 1) {
        const seed = `blobs-${link}-${i}`;
        expectRoomsAndNecks(runTestPipeline(caveShape(link), { boardId: 'test', seed }), seed);
      }
    },
  );

  it.skip(`CAVE_MODEL keeps every region at 19+ floor hexes and every neck 1-2 hexes wide (REQ-BOARD-005) over ${SEEDS} seeds`, () => {
    for (let i = 0; i < SEEDS; i += 1) {
      const seed = `cave-model-${i}`;
      expectRoomsAndNecks(runTestPipeline(CAVE_MODEL, { boardId: CAVE_MODEL.id, seed }), seed);
    }
  });

  it('FORM:blobs loop always closes one loop or asks for another attempt', () => {
    for (let i = 0; i < SEEDS; i += 1) {
      const built = runTestPipeline(caveShape('loop'), {
        boardId: 'test',
        seed: `blobs-loop-${i}`,
      });
      expect(built.links.length, `blobs-loop-${i}`).toBe(built.regions.length);
    }
  });

  it.skip.each(['chain', 'branch', 'loop'] as const)(
    'FORM:blobs %s builds 4+ connected regions of 19+ hexes with non-rectangular outline (REQ-BOARD-002, REQ-BOARD-005) over %i seeds'.replace(
      '%i',
      String(SEEDS),
    ),
    (link) => {
      for (let i = 0; i < SEEDS; i += 1) {
        const built = runTestPipeline(caveShape(link), {
          boardId: 'test',
          seed: `blobs-${link}-${i}`,
        });
        const tiles = built.map.tiles;
        const wall = HEXOBJECT_KEYS.STONE_WALL;
        const floor = tiles.filter((tile) => tokenOn(built.map, tile)?.hexobjectKey !== wall);
        expect(floor.length).toBeGreaterThanOrEqual(4 * 19);
        expect(tiles.length).toBeLessThan(BOARD_COLUMNS * BOARD_ROWS);
        for (const tile of tiles) {
          const onEdge = tile.coordinates.columnIndex === 0 || tile.coordinates.rowIndex === 0;
          if (onEdge) expect([wall, HEXOBJECT_KEYS.CAVE_EXIT]).toContain(keyOn(built.map, tile));
        }
      }
    },
  );

  it('FORM:blobs is deterministic for one seed and differs between seeds', () => {
    const first = runTestPipeline(caveShape('branch'), {
      boardId: 'test',
      seed: 'same',
    }).map.toJSON();
    const again = runTestPipeline(caveShape('branch'), {
      boardId: 'test',
      seed: 'same',
    }).map.toJSON();
    const other = runTestPipeline(caveShape('branch'), {
      boardId: 'test',
      seed: 'different',
    }).map.toJSON();
    expect(again).toEqual(first);
    expect(other).not.toEqual(first);
  });

  it('FORM:blobs link modes give chain / tree / tree-plus-loop graphs with one entry region', () => {
    for (let i = 0; i < 100; i += 1) {
      const seed = `modes-${i}`;
      const chain = runTestPipeline(caveShape('chain', 4), { boardId: 'test', seed });
      const branch = runTestPipeline(caveShape('branch', 4), { boardId: 'test', seed });
      const loop = runTestPipeline(caveShape('loop', 4), { boardId: 'test', seed });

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

  it.skip('GATES:entry builds the way in into the outer wall: on the border, with floor to step onto', () => {
    for (let i = 0; i < 100; i += 1) {
      const built = runTestPipeline(caveShape('branch'), { boardId: 'test', seed: `entry-${i}` });
      const byKey = new Map(built.map.tiles.map((tile) => [coordinateKey(tile.coordinates), tile]));
      const entry = built.map.tiles.find(
        (tile) => tokenOn(built.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.CAVE_EXIT,
      );
      expect(entry, `entry-${i}`).toBeDefined();
      const neighbours = getHexNeighbors(entry!.coordinates).map((n) =>
        byKey.get(coordinateKey(n)),
      );
      expect(
        neighbours.some((tile) => !tile),
        `border entry-${i}`,
      ).toBe(true);
      expect(
        neighbours.some(
          (tile) => tile && tokenOn(built.map, tile)?.hexobjectKey !== HEXOBJECT_KEYS.STONE_WALL,
        ),
        `floor entry-${i}`,
      ).toBe(true);
    }
  });

  it('FORM:blobs rejects a radius that cannot fit', () => {
    const recipe = caveShape('branch');
    recipe.stages.form = [{ kind: 'blobs', count: 4, radius: 9, link: 'branch' }] as never;
    expect(() => runTestPipeline(recipe, { boardId: recipe.id, seed: 'x' })).toThrow();
  });
});
