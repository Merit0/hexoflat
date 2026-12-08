import type { THexobject } from '../abstraction/hexobject-abstraction';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { pickRandom, type RandomNumberGenerator } from '../utils/random';
import { canActorStand, type StandingActor } from './actor-stand';
import type { ExitSide } from './exits';
import { isTerrainPassable, type TerrainId } from './terrain';

export interface BoardCell {
  coordinates: IHexCoordinates;
  isRevealed: boolean;
  movementBlocked?: boolean;
  hexobject: THexobject | null;
  hiddenObject?: THexobject | null;
  terrain?: TerrainId;
  exit?: ExitSide;
}

export interface BoardCells<T extends BoardCell = BoardCell> {
  tiles: readonly T[];
}

export type CellIndex<T extends BoardCell = BoardCell> = ReadonlyMap<string, T>;

export interface EnterContext {
  sight: 'REQUIRED' | 'IGNORED';
  actor: StandingActor;
}

export const HERO_STEP: EnterContext = { sight: 'REQUIRED', actor: 'PLAYER' };
export const HERO_ARRIVAL: EnterContext = { sight: 'IGNORED', actor: 'PLAYER' };

export type PlacementRule = 'LOOT_DROP' | 'PORTAL' | 'REGROWTH';

export function cellIndexOf<T extends BoardCell>(board: BoardCells<T>): Map<string, T> {
  return new Map(board.tiles.map((cell) => [coordinateKey(cell.coordinates), cell]));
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

export function blockedByToken(cell: BoardCell, actor: StandingActor = 'PLAYER'): boolean {
  return !!cell.movementBlocked || !canActorStand(cell, actor);
}

export function seenByHero(cell: BoardCell): boolean {
  return cell.isRevealed;
}

export function canEnter<T extends BoardCell>(
  cell: T | null | undefined,
  ctx: EnterContext,
): cell is T {
  if (!cell) return false;
  if (ctx.sight === 'REQUIRED' && !seenByHero(cell)) return false;
  return terrainPassable(cell) && !blockedByToken(cell, ctx.actor);
}

export function canPlaceToken(cell: BoardCell, rule: PlacementRule): boolean {
  switch (rule) {
    case 'LOOT_DROP':
      return terrainPassable(cell) && !cell.hexobject;
    case 'PORTAL':
      return cell.terrain === 'ground' && !cell.exit && !cell.hexobject && !cell.movementBlocked;
    case 'REGROWTH':
      return !cell.hexobject && !cell.movementBlocked;
  }
}

export function enterableNeighbours<T extends BoardCell>(
  cells: CellIndex<T>,
  center: IHexCoordinates,
  ctx: EnterContext,
): T[] {
  return getHexNeighbors(center)
    .map((at) => cellAt(cells, at))
    .filter((cell): cell is T => canEnter(cell, ctx));
}

export function freeCellNear(
  board: BoardCells,
  target: IHexCoordinates,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const free = enterableNeighbours(cellIndexOf(board), target, HERO_ARRIVAL);
  const chosen = random ? pickRandom(free, random) : (free[0] ?? null);
  return chosen ? { ...chosen.coordinates } : null;
}

export function arrivalCellAt(
  board: BoardCells,
  at: IHexCoordinates,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const cell = cellAt(cellIndexOf(board), at);
  return canEnter(cell, HERO_ARRIVAL) ? { ...cell.coordinates } : freeCellNear(board, at, random);
}

export function freeCellNearObject(
  board: BoardCells,
  hexobjectKey: string,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const landmark = board.tiles.find((cell) => cell.hexobject?.hexobjectKey === hexobjectKey);
  return landmark ? freeCellNear(board, landmark.coordinates, random) : null;
}

export function freeCellNearExit(
  board: BoardCells,
  side?: ExitSide,
  random?: RandomNumberGenerator,
): IHexCoordinates | null {
  const exit = board.tiles.find((cell) => cell.exit && (!side || cell.exit === side));
  if (!exit) return null;
  return freeCellNear(board, exit.coordinates, random);
}
