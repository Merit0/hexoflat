import type HexMapModel from '../map/models/hex-map-model';
import { contentKey } from '../content/content-keys';
import type { TFogPolicy } from '../map/models/hex-map-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { StaticBoardDrawing } from '../content/boards/schemas';
import type { StaticBoardDescriptor } from './board-descriptors';
import { BOARD_COLUMNS, BOARD_ROWS } from './board-size';
import { parseBoardRows } from './board-rows';
import { assembleHexMapModel } from './hex-map-assembly';
import { GROUND_CELL, VOID_CELL, type ResolvedCell } from './resolved-cell';
import { terrainFromSymbol } from './terrain';
import { classifyExits, exitSideAt, type ExitSide } from './exits';
import { EXIT_SYMBOL } from './board-symbols';
import { hashStaticDrawing } from './drawing-hash';
import { assertDrawnTokenIds } from './drawn-token-ids';
import { assertExitsStandable, assertGatesStandable } from './walled-in-gates';
import { GameBoards } from '../world/game-boards';
import { BoardCellMap } from './board-cell-map';

const VOID_SYMBOL = '~';
const GROUND_SYMBOL = '.';
const WALL_SYMBOL = '#';

export function resolveStaticDrawingCell(
  drawing: StaticBoardDrawing,
  grid: string[][],
  coordinates: IHexCoordinates,
  exits?: Map<string, ExitSide>,
): ResolvedCell {
  const symbol = grid[coordinates.rowIndex]?.[coordinates.columnIndex];
  if (symbol === undefined || symbol === VOID_SYMBOL) return VOID_CELL;
  if (symbol === GROUND_SYMBOL) return GROUND_CELL;
  if (symbol === EXIT_SYMBOL) {
    const side = exits ? exitSideAt(exits, coordinates) : undefined;
    return side ? { exists: true, exit: side } : GROUND_CELL;
  }
  const terrain = terrainFromSymbol(symbol);
  if (terrain) return { exists: true, terrain };
  if (symbol === WALL_SYMBOL) {
    return { exists: true, hexobject: { hexobjectKey: HEXOBJECT_KEYS.STONE_WALL } };
  }

  const legendEntry = drawing.legend[symbol];
  if (!legendEntry) {
    throw new Error(`static drawing "${drawing.id}": no legend entry for symbol "${symbol}"`);
  }
  return {
    exists: true,
    hexobject: { ...legendEntry, hexobjectKey: contentKey(legendEntry.hexobjectKey) },
  };
}

export interface BuiltStaticBoard {
  map: HexMapModel;
  descriptor: StaticBoardDescriptor;
  cells: BoardCellMap;
}

function drawingCells(drawing: StaticBoardDrawing): BoardCellMap {
  const grid = parseBoardRows(drawing.rows);
  const exits = classifyExits(grid);
  const cells = new BoardCellMap();
  for (let rowIndex = 0; rowIndex < BOARD_ROWS; rowIndex += 1) {
    for (let columnIndex = 0; columnIndex < BOARD_COLUMNS; columnIndex += 1) {
      const coordinates = { columnIndex, rowIndex };
      const cell = resolveStaticDrawingCell(drawing, grid, coordinates, exits);
      if (cell.exists) cells.set(coordinates, cell);
    }
  }
  return cells;
}

export function buildStaticBoard(
  drawing: StaticBoardDrawing,
  fogPolicy: TFogPolicy | undefined,
  game: GameBoards,
): BuiltStaticBoard {
  const cells = drawingCells(drawing);

  const map = assembleHexMapModel({
    boardId: drawing.id,
    tokens: game.tokens,
    boardColumns: BOARD_COLUMNS,
    boardRows: BOARD_ROWS,
    background: drawing.background,
    fogPolicy,
    cellAt: (coordinates) => cells.get(coordinates) ?? VOID_CELL,
  });
  assertDrawnTokenIds(map, drawing.id);
  assertGatesStandable(map, drawing.id);
  assertExitsStandable(map, drawing.id);

  return {
    map,
    descriptor: { kind: 'STATIC', id: drawing.id, drawingHash: hashStaticDrawing(drawing) },
    cells,
  };
}
