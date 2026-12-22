import type { THexobject } from '../abstraction/hexobject-abstraction';
import {
  freeCellNear,
  terrainPassable,
  type BoardCell,
  type BoardCells,
} from '../boards/board-queries';
import { CONTENT } from '../content/content-map';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import type { RandomNumberGenerator } from '../utils/random';
import { actorMayStandOn } from './actor-stand';

type StackLookup = (cell: BoardCell) => readonly THexobject[];

export interface TokenCells<T extends BoardCell = BoardCell> extends BoardCells<T> {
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

export function visibleTokenAt(cell: BoardCell, board: TokenCells): THexobject | null {
  return board.stackAt(cell).findLast((token) => !token.concealed) ?? null;
}

export function canPlaceToken(cell: BoardCell, key: THexobjectKey, board: TokenCells): boolean {
  const { placement } = CONTENT[key];
  const terrain = placement?.terrain;
  return (
    (terrain === 'PASSABLE'
      ? terrainPassable(cell)
      : terrain === undefined || terrain === cell.terrain) &&
    !(placement?.avoidExit && cell.exit) &&
    !visibleTokenAt(cell, board) &&
    !(placement?.requiresUnblocked && cell.movementBlocked)
  );
}

export function freeCellNearObject(
  board: TokenCells,
  hexobjectKey: string,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const landmark = board.cells.find(
    (cell) => visibleTokenAt(cell, board)?.hexobjectKey === hexobjectKey,
  );
  return landmark ? freeCellNear(board, landmark.coordinates, random) : null;
}
