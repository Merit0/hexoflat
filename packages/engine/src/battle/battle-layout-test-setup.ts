import type { BoardField, BoardToken } from '../boards/board-field';
import type { TerrainId } from '../boards/terrain';
import { drawnTokenId } from '../boards/token-ids';
import { contentKey } from '../content/content-keys';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';

export interface BattleObjectPlacement {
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
  boulders: readonly BattleObjectPlacement[] = [],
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
