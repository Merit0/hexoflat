import type { BoardField, BoardFieldInput, FieldToken } from '../boards/board-field';
import { tokensAt } from '../boards/board-field';
import { isTerrainPassable, type TerrainId } from '../boards/terrain';
import { CONTENT } from '../content/content-map';
import type { BattleCapabilities } from '../content/content-schema';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
import { nextPlaySerial, playTokenId } from '../boards/token-ids';

export type BattleCapability = keyof BattleCapabilities;

export function battleBoardMapId(battleId: string): string {
  return `battle:${battleId}`;
}

export function battleTokenId(battleId: string, serial: number): string {
  return playTokenId(battleBoardMapId(battleId), serial);
}

export function nextBattleTokenId(battleId: string, ids: Iterable<string>): string {
  return battleTokenId(battleId, nextPlaySerial(battleBoardMapId(battleId), ids));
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
