import type { THexobject } from '../abstraction/hexobject-abstraction';
import { CONTENT } from '../content/content-map';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { pickRandom, type RandomNumberGenerator } from '../utils/random';
import { actorMayStandOn, type StandingActor } from './actor-stand';
import type { ExitSide } from './exits';
import { isTerrainPassable, type TerrainId } from './terrain';

export interface BoardCell {
  readonly coordinates: IHexCoordinates;
  isRevealed: boolean;
  movementBlocked?: boolean;
  readonly terrain?: TerrainId;
  readonly exit?: ExitSide;
}

export interface BoardCells<T extends BoardCell = BoardCell> {
  readonly cells: readonly T[];
  stackAt?: (cell: BoardCell) => readonly THexobject[];
}

type TokenLookup = Pick<BoardCells, 'stackAt'>;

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

export function boardToken(cell: BoardCell, board: TokenLookup | undefined): THexobject | null {
  return board?.stackAt?.(cell).findLast((token) => !token.concealed) ?? null;
}

export function blockedByToken(
  cell: BoardCell,
  actor: StandingActor = 'PLAYER',
  board?: TokenLookup,
): boolean {
  const tokens = board?.stackAt?.(cell) ?? [];
  return !!cell.movementBlocked || tokens.some((token) => !actorMayStandOn(token, actor));
}

export function seenByHero(cell: BoardCell): boolean {
  return cell.isRevealed;
}

export function canEnter<T extends BoardCell>(
  cell: T | null | undefined,
  ctx: EnterContext,
  board?: TokenLookup,
): cell is T {
  if (!cell) return false;
  if (ctx.sight === 'REQUIRED' && !seenByHero(cell)) return false;
  return terrainPassable(cell) && !blockedByToken(cell, ctx.actor, board);
}

export function canPlaceToken(cell: BoardCell, key: THexobjectKey, board?: TokenLookup): boolean {
  const { placement } = CONTENT[key];
  const terrain = placement?.terrain;
  return (
    (terrain === 'PASSABLE'
      ? terrainPassable(cell)
      : terrain === undefined || terrain === cell.terrain) &&
    !(placement?.avoidExit && cell.exit) &&
    !boardToken(cell, board) &&
    !(placement?.requiresUnblocked && cell.movementBlocked)
  );
}

export function enterableNeighbours<T extends BoardCell>(
  cells: CellIndex<T>,
  center: IHexCoordinates,
  ctx: EnterContext,
  board?: TokenLookup,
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

export function freeCellNearObject(
  board: BoardCells,
  hexobjectKey: string,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const landmark = board.cells.find(
    (cell) => boardToken(cell, board)?.hexobjectKey === hexobjectKey,
  );
  return landmark ? freeCellNear(board, landmark.coordinates, random) : null;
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
