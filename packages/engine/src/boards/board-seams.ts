import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { canEnter, HERO_ARRIVAL } from './board-queries';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { parseBoardRows } from './board-rows';
import {
  EXIT_SYMBOL,
  GROUND_SYMBOL,
  MOUNTAIN_SYMBOL,
  VOID_SYMBOL,
  WALL_SYMBOL,
  WATER_SYMBOL,
} from './board-symbols';
import { OPPOSITE_SIDE, type ExitSide } from './exits';
import { boardCellsWithTokens } from '../world/token-commands';

const SEAM_SYMBOLS = new Set([
  EXIT_SYMBOL,
  MOUNTAIN_SYMBOL,
  WATER_SYMBOL,
  VOID_SYMBOL,
  WALL_SYMBOL,
]);

interface BoardSize {
  width: number;
  height: number;
}

interface SeamCell {
  at: IHexCoordinates;
  symbol: string;
}

function seamCoordinates(side: ExitSide, size: BoardSize): IHexCoordinates[] {
  const lastRow = size.height - 1;
  const lastColumn = size.width - 1;
  switch (side) {
    case 'N':
    case 'S': {
      const rowIndex = side === 'N' ? 0 : lastRow;
      return Array.from({ length: size.width - 2 }, (_, index) => ({
        columnIndex: index + 1,
        rowIndex,
      }));
    }
    case 'W':
    case 'E': {
      const columnIndex = side === 'W' ? 0 : lastColumn;
      return Array.from({ length: size.height - 2 }, (_, index) => ({
        columnIndex,
        rowIndex: index + 1,
      }));
    }
  }
}

function seamCells(grid: string[][], side: ExitSide): SeamCell[] {
  const size = { width: grid[0]?.length ?? 0, height: grid.length };
  return seamCoordinates(side, size).map((at) => ({
    at,
    symbol: grid[at.rowIndex][at.columnIndex],
  }));
}

export function mirrorAcrossSeam(
  at: IHexCoordinates,
  exitSide: ExitSide,
  destination: BoardSize,
): IHexCoordinates {
  switch (exitSide) {
    case 'N':
      return { columnIndex: at.columnIndex, rowIndex: destination.height - 1 };
    case 'S':
      return { columnIndex: at.columnIndex, rowIndex: 0 };
    case 'W':
      return { columnIndex: destination.width - 1, rowIndex: at.rowIndex };
    case 'E':
      return { columnIndex: 0, rowIndex: at.rowIndex };
  }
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

function inwardNeighbours(at: IHexCoordinates, side: ExitSide): IHexCoordinates[] {
  const inward = getHexNeighbors(at).filter((next) => isInward(at, next, side));
  return [
    ...inward.filter((next) => isStraight(at, next, side)),
    ...inward.filter((next) => !isStraight(at, next, side)),
  ];
}

export function landingBehindExit(
  map: HexMapModel,
  gate: IHexCoordinates,
  side: ExitSide,
): IHexCoordinates | null {
  const byKey = new Map(map.tiles.map((tile) => [coordinateKey(tile.coordinates), tile]));
  if (byKey.get(coordinateKey(gate))?.exit !== side) return null;
  const landing = inwardNeighbours(gate, side)
    .map((next) => byKey.get(coordinateKey(next)))
    .find((tile) => canEnter(tile, HERO_ARRIVAL, boardCellsWithTokens(map)) && !tile.exit);
  return landing ? { ...landing.coordinates } : null;
}

export function seamArrivalHex(
  map: HexMapModel,
  exitAt: IHexCoordinates,
  exitSide: ExitSide,
): IHexCoordinates | null {
  return landingBehindExit(map, mirrorAcrossSeam(exitAt, exitSide, map), OPPOSITE_SIDE[exitSide]);
}

export function lintSeam(
  here: { id: string; rows: string[] },
  there: { id: string; rows: string[] },
  side: ExitSide,
): string[] {
  const issues: string[] = [];
  const hereGrid = parseBoardRows(here.rows);
  const thereGrid = parseBoardRows(there.rows);
  const ours = seamCells(hereGrid, side);
  const theirs = seamCells(thereGrid, OPPOSITE_SIDE[side]);
  const name = `seam "${here.id}" ${side} / "${there.id}" ${OPPOSITE_SIDE[side]}`;
  if (ours.length !== theirs.length) return [`${name}: lines differ in length`];
  ours.forEach((cell, index) => {
    const at = coordinateKey(cell.at);
    if (cell.symbol !== theirs[index].symbol)
      issues.push(`${name}: cell ${at} is "${cell.symbol}" here, "${theirs[index].symbol}" there`);
    if (!SEAM_SYMBOLS.has(cell.symbol))
      issues.push(`${name}: cell ${at} is open ground but no '>' exit`);
  });
  for (const [grid, cells, edge] of [
    [hereGrid, ours, side],
    [thereGrid, theirs, OPPOSITE_SIDE[side]],
  ] as const) {
    for (const cell of cells.filter(({ symbol }) => symbol === EXIT_SYMBOL)) {
      const open = inwardNeighbours(cell.at, edge).some(
        (next) => grid[next.rowIndex]?.[next.columnIndex] === GROUND_SYMBOL,
      );
      if (!open) issues.push(`${name}: exit ${coordinateKey(cell.at)} has no ground behind it`);
    }
  }
  return issues;
}
