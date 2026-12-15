import type { BattleCreature, BattleState } from './battle-state';
import { hpOf, participantById } from './participants';

export function creatureById(state: BattleState, id: string): BattleCreature | undefined {
  return participantById(state, id) ?? undefined;
}

export function isAlive(creature: BattleCreature): boolean {
  return hpOf(creature) > 0;
}
