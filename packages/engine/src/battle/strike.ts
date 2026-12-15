import type { DomainEvent } from '../commands/types';
import type { BattleRules } from './battle-content';
import type { BattleCreature, BattleHand, BattleItem, BattleState } from './battle-state';
import {
  creatureById,
  freeNeighbours,
  strikeSideHexes,
  heightAt,
  isAlive,
  isHazardHex,
  terrainAt,
  type BattleBoardView,
} from './battle-board';
import { archerArc, battleDistance, isAdjacentHex } from './hex-battle-geom';
import { cheapestPaths } from './movement';
import { reject, spendTurnWill, type BattleRejection } from './battle-rejection';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
import { positionOf } from './participants';

export function isRangedStrike(
  state: BattleBoardView,
  weapon: BattleItem | null,
  attacker: BattleCreature,
  target: BattleCreature,
): boolean {
  return !!weapon?.range && !isAdjacentHex(positionOf(state, attacker), positionOf(state, target));
}

export function strikeRing(
  state: BattleState,
  target: BattleCreature,
  attacker: BattleCreature,
  ranged: boolean,
): IHexCoordinates[] {
  if (!ranged) return strikeSideHexes(state, positionOf(state, target), attacker.id);
  return archerArc(positionOf(state, target), positionOf(state, attacker)).filter((hex) => {
    return terrainAt(state, hex) !== null && !isHazardHex(state, hex);
  });
}

function strikeSide(
  state: BattleBoardView,
  target: BattleCreature,
  attacker: BattleCreature,
  ranged: boolean,
): IHexCoordinates {
  if (!ranged) return { ...positionOf(state, attacker) };
  return archerArc(positionOf(state, target), positionOf(state, attacker))[1];
}

export function reachableRing(
  state: BattleBoardView,
  attacker: BattleCreature,
  ring: readonly IHexCoordinates[],
  willLeft: number,
  rules: BattleRules,
): IHexCoordinates[] {
  const nodes = cheapestPaths(state, attacker, rules);
  return ring
    .map((hex) => ({ hex, cost: nodes.get(coordinateKey(hex))?.cost }))
    .filter((entry): entry is { hex: IHexCoordinates; cost: number } => {
      return entry.cost !== undefined && entry.cost <= willLeft;
    })
    .sort((a, b) => a.cost - b.cost)
    .map((entry) => ({ ...entry.hex }));
}

export function isCornered(state: BattleBoardView, creature: BattleCreature): boolean {
  return freeNeighbours(state, positionOf(state, creature)).every((hex) => isHazardHex(state, hex));
}

export function reachRefusal(
  state: BattleBoardView,
  attacker: BattleCreature,
  target: BattleCreature,
  weapon: BattleItem,
  willLeft: number,
  rules: BattleRules,
): BattleRejection | null {
  const distance = battleDistance(positionOf(state, attacker), positionOf(state, target));
  if (!weapon.range) {
    const ring = strikeSideHexes(state, positionOf(state, target), attacker.id);
    return reachableRing(state, attacker, ring, willLeft, rules).length > 0
      ? null
      : reject('NOT_ADJACENT');
  }
  if (distance === 1) return isCornered(state, attacker) ? null : reject('TOO_CLOSE');
  return distance >= weapon.range.min && distance <= weapon.range.max
    ? null
    : reject('OUT_OF_RANGE');
}

export function strikingItem(
  creature: BattleCreature,
  hand: BattleHand,
  rules: BattleRules,
): BattleItem | null {
  const item = creature.hands[hand];
  if (!item) return { key: 'unarmed', power: rules.unarmedPower };
  return item.power ? item : null;
}

export function strikePower(
  state: BattleState,
  attacker: BattleCreature,
  target: BattleCreature,
  hand: BattleHand,
  rules: BattleRules,
): number {
  const base = strikingItem(attacker, hand, rules)?.power ?? 0;
  const fromAbove =
    heightAt(state, positionOf(state, attacker)) > heightAt(state, positionOf(state, target));
  return base + (fromAbove ? rules.ledgeStrikeBonus : 0);
}

function validateStrike(
  state: BattleState,
  attacker: BattleCreature,
  target: BattleCreature | null,
  hand: BattleHand,
  rules: BattleRules,
): BattleRejection | null {
  if (!target || !isAlive(target) || target.side === attacker.side) return reject('NOT_AN_ENEMY');
  const weapon = strikingItem(attacker, hand, rules);
  if (!weapon) return reject('NO_WEAPON_IN_HAND');
  if (state.struckHands.includes(hand)) return reject('HAND_ALREADY_STRUCK');
  if (state.turnWill < rules.strike) return null;
  return reachRefusal(state, attacker, target, weapon, state.turnWill - rules.strike, rules);
}

export function strike(
  state: BattleState,
  attacker: BattleCreature,
  targetId: string,
  hand: BattleHand,
  rules: BattleRules,
): DomainEvent[] | BattleRejection {
  const target = creatureById(state, targetId);
  const invalid = validateStrike(state, attacker, target, hand, rules);
  if (invalid) return invalid;
  const refused = spendTurnWill(state, rules.strike);
  if (refused) return refused;

  const ranged = isRangedStrike(state, strikingItem(attacker, hand, rules), attacker, target!);
  state.strikeSeq += 1;
  const pending = {
    id: `${state.id}:strike:${state.strikeSeq}`,
    attackerId: attacker.id,
    targetId: target!.id,
    fromHex: strikeSide(state, target!, attacker, ranged),
    ring: strikeRing(state, target!, attacker, ranged),
    power: strikePower(state, attacker, target!, hand, rules),
  };
  state.pending.push(pending);
  state.struckHands.push(hand);
  state.undo = [];
  const dealt: DomainEvent = {
    type: 'STRIKE_DEALT',
    payload: {
      ...pending,
      hand,
      itemKey: strikingItem(attacker, hand, rules)!.key,
      cost: rules.strike,
      willLeft: state.turnWill,
    },
  };
  return [dealt];
}
