import type { DomainEvent } from '../commands/types';
import type { BattleRules } from './battle-content';
import type { BattleCreature, BattleState, PendingStrike } from './battle-state';
import { battleShieldSides } from './shield-stats';
import { sameHex } from './hex-battle-geom';
import { reject, type BattleRejection } from './battle-rejection';
import { aimTimeout, blockRefusal, finishBlock, settleBlock } from './reaction';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { setShields, shieldsOf } from './participants';

export function shieldCapacity(creature: BattleCreature, rules: BattleRules): number {
  return Math.min(rules.maxShieldSides, battleShieldSides(creature));
}

export function strikesOn(state: BattleState, creatureId: string): PendingStrike[] {
  return state.pending.filter((s) => s.targetId === creatureId);
}

function inAnyRing(strikes: PendingStrike[], hex: IHexCoordinates): boolean {
  return strikes.some((s) => s.ring.some((h) => sameHex(h, hex)));
}

function ringRefusal(
  state: BattleState,
  defender: BattleCreature,
  hex: IHexCoordinates,
): BattleRejection | null {
  return inAnyRing(strikesOn(state, defender.id), hex) ? null : reject('NOT_IN_RING');
}

export function placeShield(
  state: BattleState,
  defender: BattleCreature,
  hex: IHexCoordinates,
  rules: BattleRules,
): DomainEvent[] | BattleRejection {
  if (shieldCapacity(defender, rules) === 0) return reject('NO_SHIELD_IN_HAND');
  const refusedHex = ringRefusal(state, defender, hex);
  if (refusedHex) return refusedHex;
  const placed = shieldsOf(state);
  if (placed.some((h) => sameHex(h, hex))) return reject('SHIELD_ALREADY_PLACED');
  if (placed.length >= shieldCapacity(defender, rules)) {
    return reject('SHIELD_CAPACITY_REACHED');
  }

  setShields(state, [...placed, { ...hex }]);
  return [{ type: 'SHIELD_PLACED', payload: { creatureId: defender.id, hex } }];
}

export function removeShield(
  state: BattleState,
  defender: BattleCreature,
  hex: IHexCoordinates,
): DomainEvent[] | BattleRejection {
  const placed = shieldsOf(state);
  const index = placed.findIndex((h) => sameHex(h, hex));
  if (index < 0) return reject('NO_SHIELD_THERE');
  setShields(
    state,
    placed.filter((_, at) => at !== index),
  );
  return [{ type: 'SHIELD_REMOVED', payload: { creatureId: defender.id, hex } }];
}

export function takeHit(
  state: BattleState,
  defender: BattleCreature,
  atMs: number,
  rules: BattleRules,
): DomainEvent[] | BattleRejection {
  const refused = blockRefusal(state);
  if (refused) return refused;
  setShields(state, []);
  return settleBlock(state, defender, atMs, rules);
}

export function reactionTimeout(
  state: BattleState,
  actor: BattleCreature,
  atMs: number,
  rules: BattleRules,
): DomainEvent[] | BattleRejection {
  if (!state.reaction) return reject('WRONG_PHASE');
  return state.reaction.stage === 'aim'
    ? aimTimeout(state, actor, atMs, rules)
    : finishBlock(state, actor, atMs, rules);
}
