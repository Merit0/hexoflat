import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { pickRandom, type RandomNumberGenerator } from '../utils/random';
import type { ExitSide } from './exits';
import { isTerrainPassable, type TerrainId } from './terrain';

export type StandingActor = 'PLAYER' | 'AI';

export interface BoardCell {
  readonly coordinates: IHexCoordinates;
  readonly cellType?: TerrainId;
  readonly mapConnector?: ExitSide;
}

export interface BoardCells<T extends BoardCell = BoardCell> {
  readonly cells: readonly T[];
  readonly isOccupied?: (cell: BoardCell, actor: StandingActor) => boolean;
}

export interface ExploredCells<T extends BoardCell = BoardCell> extends BoardCells<T> {
  readonly isExplored: (cell: BoardCell) => boolean;
}

type Occupancy = Pick<BoardCells, 'isOccupied'>;

export type CellIndex<T extends BoardCell = BoardCell> = ReadonlyMap<string, T>;

export interface StepContext {
  readonly sight: 'REQUIRED';
  readonly actor: StandingActor;
}

export interface ArrivalContext {
  readonly sight: 'IGNORED';
  readonly actor: StandingActor;
}

export const HERO_STEP: StepContext = { sight: 'REQUIRED', actor: 'PLAYER' };
export const HERO_ARRIVAL: ArrivalContext = { sight: 'IGNORED', actor: 'PLAYER' };

type Exploration = Pick<ExploredCells, 'isExplored'>;

export function cellIndexOf<T extends BoardCell>(board: BoardCells<T>): Map<string, T> {
  return new Map(board.cells.map((cell) => [coordinateKey(cell.coordinates), cell]));
}

export function cellAt<T extends BoardCell>(
  cells: CellIndex<T>,
  at: IHexCoordinates,
): T | undefined {
  return cells.get(coordinateKey(at));
}

export function isCell(cells: CellIndex, at: IHexCoordinates): boolean {
  return cells.has(coordinateKey(at));
}

export function terrainPassable(cell: BoardCell): boolean {
  return isTerrainPassable(cell.cellType);
}

export function cellBlocked(
  cell: BoardCell,
  actor: StandingActor = 'PLAYER',
  board?: Occupancy,
): boolean {
  return !!board?.isOccupied?.(cell, actor);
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
  return terrainPassable(cell) && !cellBlocked(cell, ctx.actor, board);
}

function neighbourCells<T extends BoardCell>(
  cells: CellIndex<T>,
  center: IHexCoordinates,
): (T | undefined)[] {
  return getHexNeighbors(center).map((at) => cellAt(cells, at));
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
  board: BoardCells,
  target: IHexCoordinates,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const free = arrivalNeighbours(cellIndexOf(board), target, board);
  const chosen = random ? pickRandom(free, random) : (free[0] ?? null);
  return chosen ? { ...chosen.coordinates } : null;
}

export function anyFreeCell(
  board: BoardCells,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const free = board.cells.filter((cell) => canEnter(cell, HERO_ARRIVAL, board));
  const chosen = random ? pickRandom(free, random) : (free[0] ?? null);
  return chosen ? { ...chosen.coordinates } : null;
}

export function arrivalCellAt(
  board: BoardCells,
  at: IHexCoordinates,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const cell = cellAt(cellIndexOf(board), at);
  return canEnter(cell, HERO_ARRIVAL, board)
    ? { ...cell.coordinates }
    : freeCellNear(board, at, random);
}

export function freeCellNearExit(
  board: BoardCells,
  side?: ExitSide,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const exit = board.cells.find(
    (cell) => cell.mapConnector && (!side || cell.mapConnector === side),
  );
  if (!exit) return null;
  return freeCellNear(board, exit.coordinates, random);
}
