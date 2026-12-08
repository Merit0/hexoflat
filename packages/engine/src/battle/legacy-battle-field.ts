import type { BoardField, BoardToken } from '../boards/board-field';
import type { TerrainId } from '../boards/terrain';
import { drawnTokenId } from '../boards/token-ids';
import { contentKey } from '../content/content-keys';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { battleBoardMapId } from './battle-field';
import { readLegacyBattleCoordinates } from './legacy-battle-coordinates';

export interface LegacyBattleObject {
  id: string;
  pos: IHexCoordinates;
}

function tokenOfLook(look: string): THexobjectKey | null {
  if (look === 'wall') return HEXOBJECT_KEYS.STONE_WALL;
  return look === 'saw' ? contentKey('saw') : null;
}

const TERRAIN_OF_LOOK: Partial<Record<string, TerrainId>> = {
  rubble: 'rubble',
  ledge: 'ledge',
  oil: 'oil',
};

export function battleFieldFromLooks(
  boardId: string,
  looks: Readonly<Record<string, string>>,
  boulders: readonly LegacyBattleObject[] = [],
): BoardField {
  const cells: BoardField['cells'] = {};
  const tokens: BoardToken[] = [];
  for (const [key, look] of Object.entries(looks)) {
    const [columnIndex, rowIndex] = key.split(':').map(Number);
    const at = { columnIndex, rowIndex };
    cells[key] = TERRAIN_OF_LOOK[look] ?? 'ground';
    const token = tokenOfLook(look);
    if (token) tokens.push({ id: drawnTokenId(boardId, at), key: token, at });
  }
  for (const { id, pos } of boulders) {
    tokens.push({ id, key: HEXOBJECT_KEYS.ROCK, at: { ...pos } });
  }
  return { cells, tokens };
}

interface LegacyBattleBoard {
  board?: unknown;
  boulders?: unknown;
  field?: unknown;
}

function readLegacyBattleField(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const { board, boulders, ...rest } = raw as LegacyBattleBoard & Record<string, unknown>;
  if (rest.field !== undefined || !board || typeof board !== 'object') return raw;
  const objects = Array.isArray(boulders) ? (boulders as LegacyBattleObject[]) : [];
  return {
    ...rest,
    field: battleFieldFromLooks(
      battleBoardMapId(String(rest.id)),
      board as Record<string, string>,
      objects,
    ),
  };
}

export function readLegacyBattle(raw: unknown): unknown {
  return readLegacyBattleField(readLegacyBattleCoordinates(raw));
}
