import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { pickRandom, type RandomNumberGenerator } from '../utils/random';
import type { ExitSide } from './exits';
import { isTerrainPassable, type TerrainId } from './terrain';

export type StandingActor = 'PLAYER' | 'AI';

export interface BoardCell {
  readonly coordinates: IHexCoordinates;
  isRevealed: boolean;
  movementBlocked?: boolean;
  readonly terrain?: TerrainId;
  readonly exit?: ExitSide;
}

export interface BoardCells<T extends BoardCell = BoardCell> {
  readonly cells: readonly T[];
  readonly isOccupied?: (cell: BoardCell, actor: StandingActor) => boolean;
}

type Occupancy = Pick<BoardCells, 'isOccupied'>;

export type CellIndex<T extends BoardCell = BoardCell> = ReadonlyMap<string, T>;

export interface EnterContext {
  sight: 'REQUIRED' | 'IGNORED';
  actor: StandingActor;
}

export const HERO_STEP: EnterContext = { sight: 'REQUIRED', actor: 'PLAYER' };
export const HERO_ARRIVAL: EnterContext = { sight: 'IGNORED', actor: 'PLAYER' };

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
  return isTerrainPassable(cell.terrain);
}

export function cellBlocked(
  cell: BoardCell,
  actor: StandingActor = 'PLAYER',
  board?: Occupancy,
): boolean {
  return !!cell.movementBlocked || !!board?.isOccupied?.(cell, actor);
}

export function seenByHero(cell: BoardCell): boolean {
  return cell.isRevealed;
}

export function canEnter<T extends BoardCell>(
  cell: T | null | undefined,
  ctx: EnterContext,
  board?: Occupancy,
): cell is T {
  if (!cell) return false;
  if (ctx.sight === 'REQUIRED' && !seenByHero(cell)) return false;
  return terrainPassable(cell) && !cellBlocked(cell, ctx.actor, board);
}

export function enterableNeighbours<T extends BoardCell>(
  cells: CellIndex<T>,
  center: IHexCoordinates,
  ctx: EnterContext,
  board?: Occupancy,
): T[] {
  return getHexNeighbors(center)
    .map((at) => cellAt(cells, at))
    .filter((cell): cell is T => canEnter(cell, ctx, board));
}

export function freeCellNear(
  board: BoardCells,
  target: IHexCoordinates,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const free = enterableNeighbours(cellIndexOf(board), target, HERO_ARRIVAL, board);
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
  const exit = board.cells.find((cell) => cell.exit && (!side || cell.exit === side));
  if (!exit) return null;
  return freeCellNear(board, exit.coordinates, random);
}
