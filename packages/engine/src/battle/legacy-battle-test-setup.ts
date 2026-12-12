import { parseCoordinateKey } from '../boards/board-cell-map';
import { axialToOffset } from '../utils/hex-utils';
import type { BattleState } from './battle-state';
import { battleCentreOffset, battleStableKey } from './hex-battle-geom';
import { fieldBoulders, fieldLooks } from './battle-test-setup';
import { snapshotTestBattle } from './battle-entry-test-setup';
import { fieldOf } from './participants';

const FRAME_KEY = /^\d+:\d+$/;

function isFrameHex(value: object): value is { columnIndex: number; rowIndex: number } {
  const keys = Object.keys(value);
  return keys.length === 2 && keys.includes('columnIndex') && keys.includes('rowIndex');
}

function legacyContainer(container: unknown): unknown {
  if (!container || typeof container !== 'object') return container;
  const { at } = container as { at?: { q: number; r: number } };
  return at ? { ...container, at: battleCentreOffset(axialToOffset(at)) } : container;
}

function legacy(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(legacy);
  if (!value || typeof value !== 'object') return value;
  if (isFrameHex(value)) return battleCentreOffset(value);
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      FRAME_KEY.test(key) ? battleStableKey(parseCoordinateKey(key)) : key,
      key === 'container' ? legacyContainer(inner) : legacy(inner),
    ]),
  );
}

export function savedBeforeBoardField(battle: BattleState): unknown {
  const rest = JSON.parse(JSON.stringify(snapshotTestBattle(battle))) as Record<string, unknown>;
  delete rest.field;
  return { ...rest, board: fieldLooks(fieldOf(battle)), boulders: fieldBoulders(fieldOf(battle)) };
}

export function savedBeforeFrameCoordinates(battle: BattleState): unknown {
  return legacy(savedBeforeBoardField(battle));
}
