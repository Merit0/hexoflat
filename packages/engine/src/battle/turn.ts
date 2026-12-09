import type { DomainEvent } from '../commands/types';
import type { BattleRules } from './battle-content';
import type { BattleState } from './battle-state';
import { creatureById, isAlive } from './battle-board';
import { rollRound } from './initiative';
import { setShields } from './participants';

function resetTurnScratch(state: BattleState): void {
  state.struckHands = [];
  setShields(state, []);
  state.undo = [];
}

export function beginTurn(
  state: BattleState,
  creatureId: string,
  rules: BattleRules,
): DomainEvent[] {
  resetTurnScratch(state);
  state.activeId = creatureId;
  delete state.stance[creatureId];
  state.phase = 'act';
  state.turnWill = rules.willPerTurn;

  return [
    {
      type: 'TURN_STARTED',
      payload: { creatureId, round: state.round, phase: state.phase, will: state.turnWill },
    },
  ];
}

export function startRound(state: BattleState, rules: BattleRules): DomainEvent[] {
  state.round += 1;
  state.wounds = {};
  const events: DomainEvent[] = [];
  if (state.round === 1) {
    const { draws, order } = rollRound(state);
    state.draws = draws;
    state.order = order;
    events.push({ type: 'INITIATIVE_ROLLED', payload: { round: state.round, draws, order } });
  }
  const first = state.order.findIndex((id) => {
    const creature = creatureById(state, id);
    return !!creature && isAlive(creature);
  });
  state.turnIndex = Math.max(0, first);
  return [...events, ...beginTurn(state, state.order[state.turnIndex], rules)];
}

export function advanceTurn(state: BattleState, rules: BattleRules): DomainEvent[] {
  if (state.phase === 'ended') return [];
  for (let index = state.turnIndex + 1; index < state.order.length; index++) {
    const next = creatureById(state, state.order[index]);
    if (next && isAlive(next)) {
      state.turnIndex = index;
      return beginTurn(state, next.id, rules);
    }
  }
  return startRound(state, rules);
}

export function finishTurn(state: BattleState, stance: number, rules: BattleRules): DomainEvent[] {
  const creatureId = state.activeId;
  if (stance > 0) state.stance[creatureId] = stance;
  resetTurnScratch(state);
  state.turnWill = 0;
  const ended: DomainEvent = { type: 'TURN_ENDED', payload: { creatureId, stance } };
  return [ended, ...advanceTurn(state, rules)];
}

export function endTurnIfActiveFell(state: BattleState, rules: BattleRules): DomainEvent[] {
  const active = creatureById(state, state.activeId);
  if (state.phase === 'ended' || !active || isAlive(active)) return [];
  return finishTurn(state, 0, rules);
}

export function endTurn(state: BattleState, rules: BattleRules): DomainEvent[] {
  return finishTurn(state, Math.min(rules.stanceMax, state.turnWill), rules);
}
