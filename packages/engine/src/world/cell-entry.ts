import type { ExitSide } from '../boards/exits';
import {
  cellAt,
  cellIndexOf,
  neighbourCells,
  type BoardCell,
  type CellIndex,
} from '../boards/board-queries';
import { isTerrainPassable } from '../boards/terrain';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { pickRandom, type RandomNumberGenerator } from '../utils/random';

export type StandingActor = 'PLAYER' | 'AI';

export interface CellsWithOccupancy<T extends BoardCell = BoardCell> {
  readonly cells: readonly T[];
  readonly isOccupied?: (cell: BoardCell, actor: StandingActor) => boolean;
}

export interface ExploredCells<T extends BoardCell = BoardCell> extends CellsWithOccupancy<T> {
  readonly isExplored: (cell: BoardCell) => boolean;
}

type Occupancy = Pick<CellsWithOccupancy, 'isOccupied'>;
type Exploration = Pick<ExploredCells, 'isExplored'>;

interface StepContext {
  readonly sight: 'REQUIRED';
  readonly actor: StandingActor;
}

interface ArrivalContext {
  readonly sight: 'IGNORED';
  readonly actor: StandingActor;
}

export const HERO_STEP: StepContext = { sight: 'REQUIRED', actor: 'PLAYER' };
export const HERO_ARRIVAL: ArrivalContext = { sight: 'IGNORED', actor: 'PLAYER' };

export function terrainPassable(cell: BoardCell): boolean {
  return isTerrainPassable(cell.cellType);
}

export function canEnter<T extends BoardCell>(
  cell: T | null | undefined,
  ctx: StepContext,
  board: Occupancy & Exploration,
): cell is T;
export function canEnter<T extends BoardCell>(
  cell: T | null | undefined,
  ctx: ArrivalContext,
  board?: Occupancy,
): cell is T;
export function canEnter<T extends BoardCell>(
  cell: T | null | undefined,
  ctx: StepContext | ArrivalContext,
  board?: Occupancy & Partial<Exploration>,
): cell is T {
  if (!cell) return false;
  if (ctx.sight === 'REQUIRED' && !board?.isExplored?.(cell)) return false;
  return terrainPassable(cell) && !board?.isOccupied?.(cell, ctx.actor);
}

export function stepNeighbours<T extends BoardCell>(
  cells: CellIndex<T>,
  center: IHexCoordinates,
  board: Occupancy & Exploration,
): T[] {
  return neighbourCells(cells, center).filter((cell) => canEnter(cell, HERO_STEP, board));
}

export function arrivalNeighbours<T extends BoardCell>(
  cells: CellIndex<T>,
  center: IHexCoordinates,
  board?: Occupancy,
): T[] {
  return neighbourCells(cells, center).filter((cell) => canEnter(cell, HERO_ARRIVAL, board));
}

export function freeCellNear(
  board: CellsWithOccupancy,
  target: IHexCoordinates,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const free = arrivalNeighbours(cellIndexOf(board), target, board);
  const chosen = random ? pickRandom(free, random) : (free[0] ?? null);
  return chosen ? { ...chosen.coordinates } : null;
}

export function anyFreeCell(
  board: CellsWithOccupancy,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const free = board.cells.filter((cell) => canEnter(cell, HERO_ARRIVAL, board));
  const chosen = random ? pickRandom(free, random) : (free[0] ?? null);
  return chosen ? { ...chosen.coordinates } : null;
}

export function arrivalCellAt(
  board: CellsWithOccupancy,
  at: IHexCoordinates,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const cell = cellAt(cellIndexOf(board), at);
  return canEnter(cell, HERO_ARRIVAL, board)
    ? { ...cell.coordinates }
    : freeCellNear(board, at, random);
}

export function freeCellNearExit(
  board: CellsWithOccupancy,
  side?: ExitSide,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const exit = board.cells.find(
    (cell) => cell.mapConnector && (!side || cell.mapConnector === side),
  );
  if (!exit) return null;
  return freeCellNear(board, exit.coordinates, random);
}
