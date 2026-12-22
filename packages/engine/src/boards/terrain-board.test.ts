import { EDimension } from '../dimensions/dimensions';
import { describe, expect, it } from 'vitest';
import HexMapModel, { type ISerializedHexMap } from '../map/models/hex-map-model';
import { findShortestPath } from '../hero-movement/pathfinding-service';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { StaticBoardDrawing } from '../content/boards/schemas';
import { staticRecipe } from '../content/boards/recipes/static-recipe';
import { buildStaticBoard } from './build-static-board';
import { lintStaticDrawing } from './board-linter';
import { measureBoard } from './measure-board';
import { runBoardPipeline } from './pipeline/run-board-pipeline';
import { serializeStaticBoardDrawing } from './static-board-serializer';
import { testGame, testTokens } from '../world/game-boards-test-setup';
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

function revealAll(map: HexMapModel): void {
  for (const tile of map.cells) tile.isRevealed = true;
}

describe('terrain on boards', () => {
  it('buildStaticBoard reads ^ and = into tile terrain and leaves other tiles ground', () => {
    const { map } = buildStaticBoard(drawing(['. ^ =']), undefined, testGame());
    expect(map.cells.map((tile) => tile.terrain)).toEqual(['ground', 'mountain', 'water']);
  });

  it('RELIEF:drawing gives the pipeline the same terrain as buildStaticBoard', () => {
    const built = runBoardPipeline(
      staticRecipe(RIVER, { fog: 'SIGHT', entryObject: HEXOBJECT_KEYS.CAMPING_ENTRANCE }),
      { boardId: 'test', seed: '', game: testGame() },
    );
    expect(built.map.toJSON()).toEqual(buildStaticBoard(RIVER, undefined, testGame()).map.toJSON());
    expect(built.map.cells.filter((tile) => tile.terrain === 'water')).toHaveLength(4);
  });

  it('pathfinding goes around water through the only gap', () => {
    const { map } = buildStaticBoard(RIVER, undefined, testGame());
    revealAll(map);

    const path = findShortestPath(
      map,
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
      expect(tile?.terrain).toBe('ground');
    }
  });

  it('pathfinding refuses to end on a mountain or water tile', () => {
    const { map } = buildStaticBoard(drawing(['. ^ =']), undefined, testGame());
    revealAll(map);
    const start = { columnIndex: 0, rowIndex: 0 };

    expect(findShortestPath(map, start, { columnIndex: 1, rowIndex: 0 })).toBeNull();
    expect(findShortestPath(map, start, { columnIndex: 2, rowIndex: 0 })).toBeNull();
  });

  it('terrain survives toJSON/fromJSON and old saves without terrain load as ground', () => {
    const { map } = buildStaticBoard(drawing(['. ^ =']), undefined, testGame());
    const json = map.toJSON();

    expect(json.tiles.map((tile) => 'terrain' in tile)).toEqual([false, true, true]);
    const restored = boardFromJson(
      JSON.parse(JSON.stringify(json)) as ISerializedHexMap,
      { id: 'restored', mapId: 'restored' },
      {
        tokens: testTokens(),
      },
    );
    expect(restored.cells.map((tile) => tile.terrain)).toEqual(['ground', 'mountain', 'water']);

    const legacy = JSON.parse(JSON.stringify(json)) as ISerializedHexMap;
    for (const tile of legacy.tiles) delete tile.terrain;
    expect(
      boardFromJson(
        legacy,
        { id: 'restored', mapId: 'restored' },
        { tokens: testTokens() },
      ).cells.every((tile) => tile.terrain === 'ground'),
    ).toBe(true);
  });

  it('CHECKS:reachable fails when water cuts an object off from the entrance', () => {
    const legend = {
      G: { hexobjectKey: HEXOBJECT_KEYS.CAMPING_ENTRANCE },
      R: { hexobjectKey: HEXOBJECT_KEYS.ROCK },
    };
    const build = (rows: string[]) => {
      const recipe = staticRecipe(drawing(rows, legend), {
        fog: 'SIGHT',
        entryObject: HEXOBJECT_KEYS.CAMPING_ENTRANCE,
      });
      const withCheck = {
        ...recipe,
        stages: { ...recipe.stages, checks: [{ kind: 'reachable' }] },
      };
      return () =>
        runBoardPipeline(withCheck, { boardId: withCheck.id, seed: '', game: testGame() });
    };

    expect(build(['R = G .', ' . = . .', '. = . .'])).toThrow(/every attempt failed/);
    expect(build(['R . G .', ' . . . .', '. . . .'])).not.toThrow();
  });

  it('measureBoard treats water as impassable', () => {
    const rows = ['G . = . .', ' . . = . .', '. . = . R'];
    const legend = {
      G: { hexobjectKey: HEXOBJECT_KEYS.CAMPING_ENTRANCE },
      R: { hexobjectKey: HEXOBJECT_KEYS.ROCK },
    };
    const measured = measureBoard(
      buildStaticBoard(drawing(rows, legend), undefined, testGame()).cells,
      HEXOBJECT_KEYS.CAMPING_ENTRANCE,
    );

    expect(measured.stepsToObject[HEXOBJECT_KEYS.ROCK]).toBeNull();
    expect(measured.passableTiles).toBe(10);
  });

  it('the static drawing linter accepts and the serializer keeps ^ and = without legend entries', () => {
    expect(lintStaticDrawing(RIVER, 7, 5)).toEqual([]);
    const text = serializeStaticBoardDrawing(RIVER);
    for (const row of RIVER.rows) expect(text).toContain(`'${row}'`);
  });
});
