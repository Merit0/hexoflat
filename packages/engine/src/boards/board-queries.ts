import type HexMapModel from '../map/models/hex-map-model';
import { tokenOn } from '../world/token-commands';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import { CONTENT } from '../content/content-map';
import type { THexobjectKey } from '../registry/hexobjects-registry';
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
  hexobject?: THexobject | null;
  tokenId?: string | null;
  coveredTokenId?: string | null;
  hiddenObject?: THexobject | null;
  terrain?: TerrainId;
  exit?: ExitSide;
}

export interface BoardCells<T extends BoardCell = BoardCell> {
  tiles: readonly T[];
  tokens?: HexMapModel['tokens'];
}

export type CellIndex<T extends BoardCell = BoardCell> = ReadonlyMap<string, T>;

export interface EnterContext {
  sight: 'REQUIRED' | 'IGNORED';
  actor: StandingActor;
}

export const HERO_STEP: EnterContext = { sight: 'REQUIRED', actor: 'PLAYER' };
export const HERO_ARRIVAL: EnterContext = { sight: 'IGNORED', actor: 'PLAYER' };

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

export function boardToken(
  cell: BoardCell,
  board: Pick<BoardCells, 'tokens'> | undefined,
  layer: 'TOP' | 'COVERED' = 'TOP',
): THexobject | null {
  if (board?.tokens && cell.tokenId !== undefined && cell.coveredTokenId !== undefined)
    return tokenOn(
      { tokens: board.tokens },
      {
        tokenId: cell.tokenId,
        coveredTokenId: cell.coveredTokenId,
      },
      layer,
    );
  return (layer === 'TOP' ? cell.hexobject : cell.hiddenObject) ?? null;
}

export function blockedByToken(
  cell: BoardCell,
  actor: StandingActor = 'PLAYER',
  board?: Pick<BoardCells, 'tokens'>,
): boolean {
  return (
    !!cell.movementBlocked ||
    !canActorStand(
      {
        hexobject: boardToken(cell, board),
        hiddenObject: boardToken(cell, board, 'COVERED'),
      },
      actor,
    )
  );
}

export function seenByHero(cell: BoardCell): boolean {
  return cell.isRevealed;
}

export function canEnter<T extends BoardCell>(
  cell: T | null | undefined,
  ctx: EnterContext,
  board?: Pick<BoardCells, 'tokens'>,
): cell is T {
  if (!cell) return false;
  if (ctx.sight === 'REQUIRED' && !seenByHero(cell)) return false;
  return terrainPassable(cell) && !blockedByToken(cell, ctx.actor, board);
}

export function canPlaceToken(
  cell: BoardCell,
  key: THexobjectKey,
  board?: Pick<BoardCells, 'tokens'>,
): boolean {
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
  board?: Pick<BoardCells, 'tokens'>,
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
  const landmark = board.tiles.find(
    (cell) => boardToken(cell, board)?.hexobjectKey === hexobjectKey,
  );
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
