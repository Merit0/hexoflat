import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { BOARD_COLUMNS, BOARD_ROWS } from './board-size';
import { OPPOSITE_SIDE, type ExitSide } from './exits';

function ontoEdge(at: IHexCoordinates, side: ExitSide): IHexCoordinates {
  switch (side) {
    case 'N':
      return { columnIndex: at.columnIndex, rowIndex: 0 };
    case 'S':
      return { columnIndex: at.columnIndex, rowIndex: BOARD_ROWS - 1 };
    case 'W':
      return { columnIndex: 0, rowIndex: at.rowIndex };
    case 'E':
      return { columnIndex: BOARD_COLUMNS - 1, rowIndex: at.rowIndex };
  }
}

export function isOnEdge(at: IHexCoordinates, side: ExitSide): boolean {
  return coordinateKey(ontoEdge(at, side)) === coordinateKey(at);
}

export function seamCoordinates(side: ExitSide): IHexCoordinates[] {
  const length = side === 'N' || side === 'S' ? BOARD_COLUMNS : BOARD_ROWS;
  return Array.from({ length: length - 2 }, (_, index) =>
    ontoEdge({ columnIndex: index + 1, rowIndex: index + 1 }, side),
  );
}

export function mirrorAcrossSeam(at: IHexCoordinates, exitSide: ExitSide): IHexCoordinates {
  return ontoEdge(at, OPPOSITE_SIDE[exitSide]);
}

function isInward(from: IHexCoordinates, to: IHexCoordinates, side: ExitSide): boolean {
  switch (side) {
    case 'N':
      return to.rowIndex > from.rowIndex;
    case 'S':
      return to.rowIndex < from.rowIndex;
    case 'W':
      return to.columnIndex > from.columnIndex;
    case 'E':
      return to.columnIndex < from.columnIndex;
  }
}

function isStraight(from: IHexCoordinates, to: IHexCoordinates, side: ExitSide): boolean {
  return side === 'N' || side === 'S'
    ? to.columnIndex === from.columnIndex
    : to.rowIndex === from.rowIndex;
}

export function inwardNeighbours(at: IHexCoordinates, side: ExitSide): IHexCoordinates[] {
  const inward = getHexNeighbors(at).filter((next) => isInward(at, next, side));
  return [
    ...inward.filter((next) => isStraight(at, next, side)),
    ...inward.filter((next) => !isStraight(at, next, side)),
  ];
}
