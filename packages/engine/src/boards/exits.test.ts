import { boardCellsWithTokens } from '../world/token-commands';
import { exploreBoard } from '../world/exploration-test-setup';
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
import { classifyExits } from '../board-creator/drawn-exits';
import { buildStaticBoard } from '../board-setup/build-static-board';
import { parseBoardRows } from './board-rows';
import { canEnter, freeCellNear, freeCellNearExit, HERO_ARRIVAL } from '../world/cell-entry';
import { runBoardPipeline } from '../board-setup/pipeline/run-board-pipeline';
import { inTestGame, testTokens } from '../world/game-boards-test-setup';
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
    const { map } = inTestGame(buildStaticBoard(plain));
    const exit = map.cells.find((tile) => tile.mapConnector);

    expect(exit?.mapConnector).toBe('N');
    expect(exit?.cellType).toBe('ground');
    expect(exit ? tokenOn(map, exit) : undefined).toBeNull();
  });

  it('T4C 3.1 a drawn cell holds only its coordinates, cell type and connector', () => {
    const { map } = buildStaticBoard(drawing(['# > ^', ' . = #', '. . .']));

    for (const tile of map.cells)
      expect(
        Object.keys(tile).filter((field) => tile[field as keyof typeof tile] !== undefined),
      ).toEqual(['coordinates', 'cellType', ...(tile.mapConnector ? ['mapConnector'] : [])]);
  });

  it('T4C 3.2 a wall symbol in a drawing becomes a plain ground cell', () => {
    const { map } = buildStaticBoard(drawing(['# . .', ' . . .', '. . .']));
    const wall = map.tileAt({ columnIndex: 0, rowIndex: 0 });

    expect(wall).toMatchObject({ cellType: 'ground', mapConnector: undefined });
    expect(canEnter(wall, HERO_ARRIVAL)).toBe(true);
  });

  it('GATES:exits in the pipeline gives the same board as buildStaticBoard', () => {
    for (const board of [SILESIA_BOARD, SILESIA_NORTH_BOARD]) {
      const recipe = BOARD_CATALOGUE[board === SILESIA_BOARD ? 'silesia' : 'silesia-north'].recipe;
      expect(runBoardPipeline(recipe, { boardId: recipe.id, seed: '' }).map.toJSON()).toEqual(
        buildStaticBoard(board).map.toJSON(),
      );
    }
  });

  it('exit sides survive toJSON/fromJSON and tiles without an exit stay clean', () => {
    const { map } = buildStaticBoard(plain);
    const json = JSON.parse(JSON.stringify(map.toJSON())) as ISerializedHexMap;
    const restored = boardFromJson(json, { id: 'restored', mapId: 'restored' }, testTokens());

    expect(
      restored.cells.filter((tile) => tile.mapConnector).map((tile) => tile.mapConnector),
    ).toEqual(['N']);
    expect(json.tiles.filter((tile) => 'mapConnector' in tile)).toHaveLength(1);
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
      const { map } = buildStaticBoard(drawing);
      return map.cells.filter((tile) => tile.mapConnector).map((tile) => [drawing, tile] as const);
    })) {
      const { map } = inTestGame(buildStaticBoard(board));
      exploreBoard(map);
      const anchor = map.cells.find(
        (tile) => !tile.mapConnector && tokenIdOn(map, tile) === null && tile.cellType === 'ground',
      )!;
      const camp = map.cells.find(
        (tile) => tokenOn(map, tile)?.hexobjectKey === HEXOBJECT_KEYS.CAMPING_ENTRANCE,
      );

      expect(
        findShortestPath(boardCellsWithTokens(map), anchor.coordinates, exit.coordinates),
        board.id,
      ).not.toBeNull();
      if (camp) {
        const neighbour = map.cells.find(
          (tile) =>
            tokenIdOn(map, tile) === null &&
            Math.abs(tile.coordinates.columnIndex - camp.coordinates.columnIndex) <= 1 &&
            Math.abs(tile.coordinates.rowIndex - camp.coordinates.rowIndex) <= 1 &&
            tile.cellType === 'ground',
        )!;
        expect(
          findShortestPath(boardCellsWithTokens(map), neighbour.coordinates, exit.coordinates),
        ).not.toBeNull();
      }
    }
  });
});

describe('placing a hero by an exit', () => {
  const board = buildStaticBoard(
    drawing(['~ > ~ ~', ' . = . ~', `~ . . ${'~ '.repeat(13)}. >`, ' ~ . . . ~']),
  ).map;

  it('freeCellNearExit stands next to the exit on the requested side, never on water', () => {
    const north = freeCellNearExit(board, 'N');
    const tile = board.cells.find(
      (candidate) =>
        candidate.coordinates.columnIndex === north?.columnIndex &&
        candidate.coordinates.rowIndex === north?.rowIndex,
    );

    expect(north).not.toBeNull();
    expect(tile?.cellType).toBe('ground');
  });

  it('freeCellNearExit returns null when the board has no exit on that side', () => {
    expect(freeCellNearExit(board, 'W')).toBeNull();
    expect(freeCellNearExit(buildStaticBoard(drawing(['. .'])).map)).toBeNull();
  });

  it('freeCellNear skips water and mountain neighbours', () => {
    const map = buildStaticBoard(drawing(['= . ^'])).map;
    const spot = freeCellNear(map, { columnIndex: 1, rowIndex: 0 });
    expect(spot).toBeNull();
  });
});
