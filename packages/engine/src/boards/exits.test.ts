import { EDimension } from '../dimensions/dimensions';
import { describe, expect, it } from 'vitest';
import { type ISerializedHexMap } from '../map/models/hex-map-model';
import { findShortestPath } from '../hero-movement/pathfinding-service';
import {
  BOARD_ATLAS,
  atlasNeighbour,
  arrivalSideFor,
  expectedExitSides,
} from '../content/boards/atlas';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { SILESIA_NORTH_BOARD } from '../content/boards/static/silesia-north';
import { BOARD_CATALOGUE } from '../content/boards/board-catalogue';
import { STATIC_DRAWINGS, type StaticBoardDrawing } from '../content/boards';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { buildStaticBoard } from './build-static-board';
import { classifyExits } from './exits';
import { parseBoardRows } from './board-rows';
import { freeCellNear, freeCellNearExit } from './board-queries';
import { runBoardPipeline } from './pipeline/run-board-pipeline';
import { testGame, testTokens } from '../world/game-boards-test-setup';
import { tokenIdOn, tokenOn } from '../world/token-commands';
import { boardFromJson } from '../world/game-boards';

function drawing(rows: string[]): StaticBoardDrawing {
  return { id: 'exit-probe', dimension: EDimension.EARTH, background: '', legend: {}, rows };
}

describe('exit sides', () => {
  it('classifyExits names the side of the shape an arrow sits nearest to', () => {
    const grid = parseBoardRows([
      '~ ~ > ~ ~',
      ' ~ . . . ~',
      '> . . . >',
      ' ~ . . . ~',
      '~ ~ > ~ ~',
    ]);
    const sides = [...classifyExits(grid).entries()].sort();

    expect(sides).toEqual([
      ['0:2', 'W'],
      ['2:0', 'N'],
      ['2:4', 'S'],
      ['4:2', 'E'],
    ]);
  });

  it('an arrow in a corner of the shape resolves deterministically, north before west', () => {
    expect(classifyExits(parseBoardRows(['> . .', ' . . .', '. . .'])).get('0:0')).toBe('N');
  });

  it('a board without arrows has no exits', () => {
    expect(classifyExits(parseBoardRows(['. . .'])).size).toBe(0);
  });
});

describe('exit tiles', () => {
  const plain = drawing(['. > .', ' . . .', '. . .']);

  it('buildStaticBoard marks exit tiles as passable ground carrying their side', () => {
    const { map } = buildStaticBoard(plain, undefined, testGame());
    const exit = map.cells.find((tile) => tile.exit);

    expect(exit?.exit).toBe('N');
    expect(exit?.terrain).toBe('ground');
    expect(exit ? tokenOn(map, exit) : undefined).toBeNull();
  });

  it('GATES:exits in the pipeline gives the same board as buildStaticBoard', () => {
    for (const board of [SILESIA_BOARD, SILESIA_NORTH_BOARD]) {
      const recipe = BOARD_CATALOGUE[board === SILESIA_BOARD ? 'silesia' : 'silesia-north'].recipe;
      expect(
        runBoardPipeline(recipe, { boardId: recipe.id, seed: '', game: testGame() }).map.toJSON(),
      ).toEqual(buildStaticBoard(board, undefined, testGame()).map.toJSON());
    }
  });

  it('exit sides survive toJSON/fromJSON and tiles without an exit stay clean', () => {
    const { map } = buildStaticBoard(plain, undefined, testGame());
    const json = JSON.parse(JSON.stringify(map.toJSON())) as ISerializedHexMap;
    const restored = boardFromJson(
      json,
      { id: 'restored', mapId: 'restored' },
      { tokens: testTokens() },
    );

    expect(restored.cells.filter((tile) => tile.exit).map((tile) => tile.exit)).toEqual(['N']);
    expect(json.tiles.filter((tile) => 'exit' in tile)).toHaveLength(1);
  });
});

describe('atlas', () => {
  it('atlasNeighbour finds the board on each side, north being y - 1', () => {
    expect(atlasNeighbour('silesia', 'N')).toBe('silesia-north');
    expect(atlasNeighbour('silesia-north', 'S')).toBe('silesia');
    expect(atlasNeighbour('silesia', 'W')).toBe('silesia-west');
    expect(atlasNeighbour('silesia', 'E')).toBe('silesia-east');
    expect(atlasNeighbour('silesia', 'S')).toBe('silesia-south');
    expect(atlasNeighbour('silesia-east', 'W')).toBe('silesia');
    expect(atlasNeighbour('silesia-north', 'E')).toBeNull();
    expect(atlasNeighbour('nowhere', 'N')).toBeNull();
  });

  it('expectedExitSides lists the sides that have a neighbour; arrival is the opposite side', () => {
    expect(expectedExitSides('silesia')).toEqual(['N', 'S', 'W', 'E']);
    expect(expectedExitSides('silesia-north')).toEqual(['S']);
    expect(expectedExitSides('silesia-west')).toEqual(['E']);
    expect(expectedExitSides('silesia-east')).toEqual(['W']);
    expect(expectedExitSides('silesia-south')).toEqual(['N']);
    expect(arrivalSideFor('N')).toBe('S');
    expect(Object.keys(BOARD_ATLAS)).toContain('silesia');
  });

  it('every exit of a real board can be walked to from the rest of the board', () => {
    for (const [board, exit] of STATIC_DRAWINGS.flatMap((drawing) => {
      const { map } = buildStaticBoard(drawing, undefined, testGame());
      return map.cells.filter((tile) => tile.exit).map((tile) => [drawing, tile] as const);
    })) {
      const { map } = buildStaticBoard(board, undefined, testGame());
      for (const tile of map.cells) tile.isRevealed = true;
      const anchor = map.cells.find(
        (tile) => !tile.exit && tokenIdOn(map, tile) === null && tile.terrain === 'ground',
      )!;
      const camp = map.cells.find(
        (tile) => tokenOn(map, tile)?.hexobjectKey === HEXOBJECT_KEYS.CAMPING_ENTRANCE,
      );

      expect(findShortestPath(map, anchor.coordinates, exit.coordinates), board.id).not.toBeNull();
      if (camp) {
        const neighbour = map.cells.find(
          (tile) =>
            tokenIdOn(map, tile) === null &&
            Math.abs(tile.coordinates.columnIndex - camp.coordinates.columnIndex) <= 1 &&
            Math.abs(tile.coordinates.rowIndex - camp.coordinates.rowIndex) <= 1 &&
            tile.terrain === 'ground',
        )!;
        expect(findShortestPath(map, neighbour.coordinates, exit.coordinates)).not.toBeNull();
      }
    }
  });
});

describe('placing a hero by an exit', () => {
  const board = buildStaticBoard(
    drawing(['~ > ~ ~', ' . = . ~', '~ . . > ~', ' ~ . . . ~']),
    undefined,
    testGame(),
  ).map;

  it('freeCellNearExit stands next to the exit on the requested side, never on water', () => {
    const north = freeCellNearExit(board, 'N');
    const tile = board.cells.find(
      (candidate) =>
        candidate.coordinates.columnIndex === north?.columnIndex &&
        candidate.coordinates.rowIndex === north?.rowIndex,
    );

    expect(north).not.toBeNull();
    expect(tile?.terrain).toBe('ground');
  });

  it('freeCellNearExit returns null when the board has no exit on that side', () => {
    expect(freeCellNearExit(board, 'W')).toBeNull();
    expect(
      freeCellNearExit(buildStaticBoard(drawing(['. .']), undefined, testGame()).map),
    ).toBeNull();
  });

  it('freeCellNear skips water and mountain neighbours', () => {
    const map = buildStaticBoard(drawing(['= . ^']), undefined, testGame()).map;
    const spot = freeCellNear(map, { columnIndex: 1, rowIndex: 0 });
    expect(spot).toBeNull();
  });
});
