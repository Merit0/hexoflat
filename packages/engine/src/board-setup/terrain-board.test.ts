import { boardCellsWithTokens } from '../world/token-commands';
import { exploreBoard } from '../world/exploration-test-setup';
import { EDimension } from '../dimensions/dimensions';
import { describe, expect, it } from 'vitest';
import type { ISerializedHexMap } from '../map/models/hex-map-model';
import { findShortestPath } from '../hero-movement/pathfinding-service';
import type { StaticBoardDrawing } from '../content/boards/schemas';
import { staticRecipe } from '../content/boards/recipes/static-recipe';
import { buildStaticBoard } from './build-static-board';
import { lintStaticDrawing } from './board-linter';
import { runBoardPipeline } from './pipeline/run-board-pipeline';
import { serializeStaticBoardDrawing } from './static-board-serializer';
import { inTestGame, testTokens } from '../world/game-boards-test-setup';
import { boardFromJson } from '../world/game-boards';

function drawing(rows: string[], legend: StaticBoardDrawing['legend'] = {}): StaticBoardDrawing {
  return { id: 'terrain-probe', dimension: EDimension.EARTH, background: '', legend, rows };
}

const RIVER = drawing([
  '. . . = . . .',
  ' . . . = . . .',
  '. . . = . . .',
  ' . . . . . . .',
  '. . . = . . .',
]);

describe('terrain on boards', () => {
  it('buildStaticBoard reads ^ and = into tile terrain and leaves other tiles ground', () => {
    const { map } = buildStaticBoard(drawing(['. ^ =']));
    expect(map.cells.map((tile) => tile.cellType)).toEqual(['ground', 'mountain', 'water']);
  });

  it('RELIEF:drawing gives the pipeline the same terrain as buildStaticBoard', () => {
    const built = runBoardPipeline(staticRecipe(RIVER, { fog: 'SIGHT' }), {
      boardId: 'test',
      seed: '',
    });
    expect(built.map.toJSON()).toEqual(buildStaticBoard(RIVER).map.toJSON());
    expect(built.map.cells.filter((tile) => tile.cellType === 'water')).toHaveLength(4);
  });

  it('pathfinding goes around water through the only gap', () => {
    const { map } = inTestGame(buildStaticBoard(RIVER));
    exploreBoard(map);

    const path = findShortestPath(
      boardCellsWithTokens(map),
      { columnIndex: 0, rowIndex: 0 },
      { columnIndex: 6, rowIndex: 0 },
    );

    expect(path).not.toBeNull();
    expect(path?.some((step) => step.rowIndex === 3)).toBe(true);
    for (const step of path ?? []) {
      const tile = map.cells.find(
        (candidate) =>
          candidate.coordinates.columnIndex === step.columnIndex &&
          candidate.coordinates.rowIndex === step.rowIndex,
      );
      expect(tile?.cellType).toBe('ground');
    }
  });

  it('pathfinding refuses to end on a mountain or water tile', () => {
    const { map } = inTestGame(buildStaticBoard(drawing(['. ^ ='])));
    exploreBoard(map);
    const start = { columnIndex: 0, rowIndex: 0 };

    expect(
      findShortestPath(boardCellsWithTokens(map), start, { columnIndex: 1, rowIndex: 0 }),
    ).toBeNull();
    expect(
      findShortestPath(boardCellsWithTokens(map), start, { columnIndex: 2, rowIndex: 0 }),
    ).toBeNull();
  });

  it('terrain survives toJSON/fromJSON and old saves without terrain load as ground', () => {
    const { map } = buildStaticBoard(drawing(['. ^ =']));
    const json = map.toJSON();

    expect(json.tiles.map((tile) => 'cellType' in tile)).toEqual([false, true, true]);
    const restored = boardFromJson(
      JSON.parse(JSON.stringify(json)) as ISerializedHexMap,
      { id: 'restored', mapId: 'restored' },
      testTokens(),
    );
    expect(restored.cells.map((tile) => tile.cellType)).toEqual(['ground', 'mountain', 'water']);

    const legacy = JSON.parse(JSON.stringify(json)) as ISerializedHexMap;
    for (const tile of legacy.tiles) delete tile.cellType;
    expect(
      boardFromJson(legacy, { id: 'restored', mapId: 'restored' }, testTokens()).cells.every(
        (tile) => tile.cellType === 'ground',
      ),
    ).toBe(true);
  });

  it('the static drawing linter accepts and the serializer keeps ^ and = without legend entries', () => {
    expect(lintStaticDrawing(RIVER, 7, 5)).toEqual([]);
    const text = serializeStaticBoardDrawing(RIVER);
    for (const row of RIVER.rows) expect(text).toContain(`'${row}'`);
  });
});
