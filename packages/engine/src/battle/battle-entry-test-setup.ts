import { z } from 'zod';
import { boardFieldSchema } from '../boards/board-field';
import { locationDropContext } from '../registry/location-drop-context';
import { coordinateKey } from '../utils/hex-utils';
import { BATTLE_RULES, type BattleRules } from './battle-content';
import { battleBoardMapId, type BattleHexLook } from './battle-field';
import {
  battleCreatureSchema,
  battleStateSchema,
  hexCoordinatesSchema,
  type BattleCreatureView,
  type BattleSetupInput,
  type BattleState,
  type BattleSnapshot,
} from './battle-state';
import type { BattleResult } from './apply-battle';
import { BATTLE_CENTRE, BATTLE_FRAME, battleDistance } from './hex-battle-geom';
import { battleFieldFromLooks, type BattleObjectPlacement } from './battle-layout-test-setup';
import { testGame } from '../world/game-boards-test-setup';
import type { GameBoards } from '../world/game-boards';
import { loadBattleBoard } from '../world/battle-board-tokens';
import {
  attachGraveContainer,
  fieldOf,
  participantsOf,
  participantSnapshot,
  shieldsOf,
  setParticipantShields,
} from './participants';
import { startBattle } from './start-battle';

const testBattleSnapshotSchema = battleStateSchema.omit({ boardId: true }).extend({
  field: boardFieldSchema,
  creatures: z.array(battleCreatureSchema).min(2),
  placedShields: z.array(hexCoordinatesSchema),
});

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
  game: GameBoards = testGame(),
): BattleResult {
  return startBattle(setup, { game, locationKey: 'cave' }, rules);
}

export function battleWith(
  creatures: BattleCreatureView[],
  board: Record<string, BattleHexLook> = hexagonBoard(),
  seed = 'test-seed',
  boulders: BattleObjectPlacement[] = [],
): BattleState {
  const battle = testBattleStart({
    id: 'b1',
    seed,
    field: battleFieldFromLooks(battleBoardMapId('b1'), board, boulders),
    creatures,
    tokenSecret: TEST_TOKEN_SECRET,
  }).battle;
  battle.dropContext = locationDropContext('cave');
  return battle;
}

export function readTestBattle(raw: unknown): BattleState {
  const { field, creatures, placedShields, ...control } = testBattleSnapshotSchema.parse(raw);
  const state = { ...control, boardId: battleBoardMapId(control.id) };
  loadBattleBoard(state, field, creatures, {
    game: testGame(),
    locationKey: 'cave',
    restoring: true,
  });
  setParticipantShields(state, state.activeId, placedShields, true);
  for (const grave of state.collect?.graves ?? []) attachGraveContainer(state, grave, true);
  return state;
}

export function snapshotTestBattle(state: BattleState): BattleSnapshot {
  const { boardId: _, ...control } = state;
  return structuredClone({
    ...control,
    placedShields: shieldsOf(state),
    field: fieldOf(state),
    creatures: participantsOf(state).map((p) => participantSnapshot(state, p)),
  });
}

export function checkTestBattle(raw: unknown) {
  const snapshot =
    raw && typeof raw === 'object' && 'boardId' in raw && !('field' in raw)
      ? snapshotTestBattle(raw as BattleState)
      : raw;
  const parsed = testBattleSnapshotSchema.safeParse(snapshot);
  return parsed.success ? { success: true as const, data: readTestBattle(parsed.data) } : parsed;
}

export function reloadedBattle(state: BattleState): BattleState {
  return readTestBattle(JSON.parse(JSON.stringify(snapshotTestBattle(state))));
}
