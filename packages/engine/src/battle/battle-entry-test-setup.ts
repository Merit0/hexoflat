import { locationDropContext } from '../registry/location-drop-context';
import { coordinateKey } from '../utils/hex-utils';
import { BATTLE_RULES, type BattleRules } from './battle-content';
import { battleBoardMapId, type BattleHexLook } from './battle-field';
import {
  battleStateSchema,
  type BattleCreature,
  type BattleSetupInput,
  type BattleState,
} from './battle-state';
import type { BattleResult } from './apply-battle';
import { BATTLE_CENTRE, BATTLE_FRAME, battleDistance } from './hex-battle-geom';
import { battleFieldFromLooks, type LegacyBattleObject } from './legacy-battle-field';
import { startBattle } from './start-battle';

export const TEST_TOKEN_SECRET = { seed: 'test-token-secret', mapId: 'test-map' };

export function hexagonBoard(
  radius = 3,
  overrides: Record<string, BattleHexLook> = {},
): Record<string, BattleHexLook> {
  const board: Record<string, BattleHexLook> = {};
  for (let rowIndex = 0; rowIndex < BATTLE_FRAME.rows; rowIndex++) {
    for (let columnIndex = 0; columnIndex < BATTLE_FRAME.columns; columnIndex++) {
      const hex = { columnIndex, rowIndex };
      if (battleDistance(hex, BATTLE_CENTRE) <= radius) board[coordinateKey(hex)] = 'floor';
    }
  }
  return { ...board, ...overrides };
}

export function testBattleStart(
  setup: BattleSetupInput,
  rules: BattleRules = BATTLE_RULES,
): BattleResult {
  return startBattle(setup, rules);
}

export function battleWith(
  creatures: BattleCreature[],
  board: Record<string, BattleHexLook> = hexagonBoard(),
  seed = 'test-seed',
  boulders: LegacyBattleObject[] = [],
): BattleState {
  const battle = testBattleStart({
    id: 'b1',
    seed,
    field: battleFieldFromLooks(battleBoardMapId('b1'), board, boulders),
    creatures,
    tokenSecret: TEST_TOKEN_SECRET,
  }).battle;
  return { ...battle, dropContext: locationDropContext('cave') };
}

export function readTestBattle(raw: unknown): BattleState {
  return battleStateSchema.parse(raw);
}

export function checkTestBattle(raw: unknown): ReturnType<typeof battleStateSchema.safeParse> {
  return battleStateSchema.safeParse(raw);
}

export function reloadedBattle(state: BattleState): BattleState {
  return readTestBattle(JSON.parse(JSON.stringify(state)));
}
