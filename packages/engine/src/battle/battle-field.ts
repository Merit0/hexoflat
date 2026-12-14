import { cellAt, cellIndexOf } from '../boards/board-queries';
import { BoardNotLoadedError } from '../map/models/board-token-store';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import type { GameBoards } from '../world/game-boards';
import { placeToken, removeToken, tokenOn, type TokenCell } from '../world/token-commands';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { BattleState } from './battle-state';
import type { BoardField, BoardFieldInput, BoardToken, FieldToken } from '../boards/board-field';
import { tokensAt } from '../boards/board-field';
import { isTerrainPassable, type TerrainId } from '../boards/terrain';
import { CONTENT } from '../content/content-map';
import type { BattleCapabilities } from '../content/content-schema';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
import { playTokenId } from '../boards/token-ids';

export type BattleCapability = keyof BattleCapabilities;

export function battleBoardMapId(battleId: string): string {
  return `battle:${battleId}`;
}

export function battleTokenId(battleId: string, serial: number): string {
  return playTokenId(battleBoardMapId(battleId), serial);
}

export function battleCapabilitiesOf(key: string): BattleCapabilities {
  const entry = (CONTENT as Readonly<Record<string, { battle?: BattleCapabilities }>>)[key];
  return entry?.battle ?? {};
}

export function tokenCan(token: { key: string }, capability: BattleCapability): boolean {
  const value = battleCapabilitiesOf(token.key)[capability];
  return value !== undefined && value !== false;
}

export function pushWeightOf(token: { key: string }): number | null {
  return battleCapabilitiesOf(token.key).pushable?.weight ?? null;
}

export function capableTokenAt<F extends BoardFieldInput>(
  field: F,
  hex: IHexCoordinates,
  capability: BattleCapability,
): FieldToken<F> | null {
  return tokensAt(field, hex).find((token) => tokenCan(token, capability)) ?? null;
}

export function capableTokens<F extends BoardFieldInput>(
  field: F,
  capability: BattleCapability,
): FieldToken<F>[] {
  return field.tokens.filter((token) => tokenCan(token, capability));
}

export const BATTLE_HEX_LOOKS = ['floor', 'wall', 'rubble', 'ledge', 'oil', 'saw'] as const;
export type BattleHexLook = (typeof BATTLE_HEX_LOOKS)[number];

const LOOK_OF_TERRAIN: Partial<Record<TerrainId, BattleHexLook>> = {
  rubble: 'rubble',
  ledge: 'ledge',
  oil: 'oil',
};

export function battleHexLook(field: BoardFieldInput, hex: IHexCoordinates): BattleHexLook | null {
  const terrain = field.cells[coordinateKey(hex)];
  if (!terrain) return null;
  if (!isTerrainPassable(terrain) || capableTokenAt(field, hex, 'blocks')) return 'wall';
  if (capableTokenAt(field, hex, 'hazard')) return 'saw';
  return LOOK_OF_TERRAIN[terrain] ?? 'floor';
}

export function battleFieldLooks(field: BoardFieldInput): Record<string, BattleHexLook> {
  return Object.fromEntries(
    Object.keys(field.cells).map((key) => {
      const [columnIndex, rowIndex] = key.split(':').map(Number);
      return [key, battleHexLook(field, { columnIndex, rowIndex }) ?? 'floor'];
    }),
  );
}

export function clearBattleHex(field: BoardField, hex: IHexCoordinates): void {
  field.cells[coordinateKey(hex)] = 'ground';
  field.tokens = field.tokens.filter(
    ({ at }) => at.columnIndex !== hex.columnIndex || at.rowIndex !== hex.rowIndex,
  );
}

interface BattleBoardStore {
  game: GameBoards;
  cells: ReturnType<typeof cellIndexOf<HexTileModel>>;
  participantIds: string[];
  propIds: string[];
}

const boards = new WeakMap<BattleState, BattleBoardStore>();

export function bindBattleBoard(
  state: BattleState,
  game: GameBoards,
  map: HexMapModel,
  participantIds: string[],
  propIds: string[],
): void {
  boards.set(state, { game, cells: cellIndexOf(map), participantIds, propIds });
}

export function battleBoardStore(state: BattleState): BattleBoardStore {
  const store = boards.get(state);
  if (!store) throw new BoardNotLoadedError();
  return store;
}

export function boardOfBattle(state: BattleState): HexMapModel {
  const map = battleBoardStore(state).game.boardOf(state.boardId);
  if (!map) throw new BoardNotLoadedError();
  return map;
}

export function battleCellAt(state: BattleState, at: IHexCoordinates): HexTileModel | undefined {
  return cellAt(battleBoardStore(state).cells, at);
}

export function requiredBattleCell(state: BattleState, at: IHexCoordinates): HexTileModel {
  const tile = battleCellAt(state, at);
  if (!tile) throw new Error(`BATTLE_CELL_MISSING: ${coordinateKey(at)}`);
  return tile;
}

export function battleTokenCell(map: HexMapModel, id: string): TokenCell | null {
  for (const tile of map.tiles) {
    if (tile.actorTokenId === id) return { tile, layer: 'ACTOR' };
    if (tile.tokenId === id) return { tile, layer: 'TOP' };
    if (tile.coveredTokenId === id) return { tile, layer: 'COVERED' };
  }
  return null;
}

export function battlePropAt(map: HexMapModel, cell: TokenCell): BoardToken | null {
  const token = tokenOn(map, cell.tile, cell.layer);
  return token && !token.battleParticipant
    ? { id: token.id, key: token.hexobjectKey, at: { ...cell.tile.coordinates } }
    : null;
}

export function battleFieldOf(state: BattleState): BoardField {
  const map = boardOfBattle(state);
  const props = new Map<string, BoardToken>();
  const cells: BoardField['cells'] = {};
  for (const tile of map.tiles) {
    cells[coordinateKey(tile.coordinates)] = tile.terrain;
    for (const layer of ['TOP', 'COVERED'] as const) {
      const prop = battlePropAt(map, { tile, layer });
      if (prop) props.set(prop.id, prop);
    }
  }
  const orderedProps = battleBoardStore(state).propIds.flatMap((id) => {
    const prop = props.get(id);
    props.delete(id);
    return prop ? [prop] : [];
  });
  return { cells, tokens: [...orderedProps, ...props.values()] };
}

export function setField(state: BattleState, field: BoardField): void {
  const map = boardOfBattle(state);
  const { propIds } = battleBoardStore(state);
  for (const id of propIds) {
    const cell = battleTokenCell(map, id);
    if (cell) removeToken('CROUPIER', map, cell.tile, cell.layer);
  }
  for (const tile of map.tiles) {
    const { columnIndex, rowIndex } = tile.coordinates;
    const terrain = field.cells[`${columnIndex}:${rowIndex}`];
    if (terrain !== undefined) tile.terrain = terrain;
  }
  for (const { id, key, at } of field.tokens) {
    const tile = requiredBattleCell(state, at);
    placeToken(
      'CROUPIER',
      map,
      tile,
      HexObjectFactory.create(id, key),
      tile.tokenId ? 'COVERED' : 'TOP',
    );
  }
  propIds.splice(0, propIds.length, ...field.tokens.map(({ id }) => id));
}

export function clearBattleCell(state: BattleState, at: IHexCoordinates): void {
  const tile = requiredBattleCell(state, at);
  const map = boardOfBattle(state);
  tile.terrain = 'ground';
  for (const layer of ['TOP', 'COVERED'] as const) {
    if (battlePropAt(map, { tile, layer })) removeToken('CROUPIER', map, tile, layer);
  }
}
