import type { DomainEvent } from '../commands/types';
import { BATTLE_RULES, type BattleRules } from './battle-content';
import { battleSetupSchema, type BattleSetupInput, type BattleState } from './battle-state';
import type { BattleResult } from './apply-battle';
import { startRound } from './turn';
import { participantsOf, positionOf } from './participants';

export function startBattle(
  setup: BattleSetupInput,
  rules: BattleRules = BATTLE_RULES,
): BattleResult {
  const parsed = battleSetupSchema.parse(setup);
  const battle: BattleState = {
    ...structuredClone(parsed),
    round: 0,
    draws: {},
    order: [],
    turnIndex: 0,
    activeId: '',
    phase: 'act',
    turnWill: 0,
    stance: {},
    struckHands: [],
    placedShields: [],
    wounds: {},
    pending: [],
    undo: [],
    strikeSeq: 0,
    taskSeq: 0,
    ...(rules.graveLootEnabled ? { lootEnabled: true, fallen: [] } : {}),
  };
  const started: DomainEvent = {
    type: 'BATTLE_STARTED',
    payload: {
      battleId: battle.id,
      creatures: participantsOf(battle).map((c) => ({
        id: c.id,
        side: c.side,
        kind: c.kind,
        pos: positionOf(battle, c),
      })),
    },
  };
  return { battle, events: [started, ...startRound(battle, rules)] };
}
