import type { THexobject } from '../abstraction/hexobject-abstraction';
import type { BoardCell } from '../boards/board-queries';
import { freeCellNear, terrainPassable, type CellsWithOccupancy } from './cell-entry';
import { CONTENT } from '../content/content-map';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import type { RandomNumberGenerator } from '../utils/random';
import { activeBehaviorOf } from './active-behavior';
import { actorMayStandOn } from './actor-stand';

type StackLookup = (cell: BoardCell) => readonly Readonly<THexobject>[];

export interface TokenCells<T extends BoardCell = BoardCell> extends CellsWithOccupancy<T> {
  readonly stackAt: StackLookup;
}

export function tokenCellsOf<T extends BoardCell>(
  cells: readonly T[],
  stackAt: StackLookup,
): TokenCells<T> {
  return {
    cells,
    stackAt,
    isOccupied: (cell, actor) => stackAt(cell).some((token) => !actorMayStandOn(token, actor)),
  };
}

export function visibleTokenAt(cell: BoardCell, board: TokenCells): Readonly<THexobject> | null {
  return board.stackAt(cell).findLast((token) => !token.concealed) ?? null;
}

export function canPlaceToken(cell: BoardCell, key: THexobjectKey, board: TokenCells): boolean {
  const { placement } = CONTENT[key];
  const terrain = placement?.terrain;
  return (
    (terrain === 'PASSABLE'
      ? terrainPassable(cell)
      : terrain === undefined || terrain === cell.cellType) &&
    !(placement?.avoidExit && cell.mapConnector) &&
    !visibleTokenAt(cell, board)
  );
}

export function freeCellNearObject(
  board: TokenCells,
  hexobjectKey: string,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const landmark = board.cells.find((cell) => {
    const token = visibleTokenAt(cell, board);
    return !!token && activeBehaviorOf(token)?.hexobjectKey === hexobjectKey;
  });
  return landmark ? freeCellNear(board, landmark.coordinates, random) : null;
}
