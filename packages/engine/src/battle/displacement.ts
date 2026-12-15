import type { DomainEvent } from '../commands/types';
import type { BattleRules } from './battle-content';
import type { BattleCreature, BattleState } from './battle-state';
import type { BoardToken } from '../boards/board-field';
import { pushWeightOf } from './battle-field';
import {
  creatureById,
  heightAt,
  isAlive,
  isFreeHex,
  isHazardHex,
  terrainAt,
  type BattleBoardView,
} from './battle-board';
import { battleDistance, directionIndex, hexInDirection } from './hex-battle-geom';
import { reject, type BattleRejection } from './battle-rejection';
import { damageAndCheckBattleEnd } from './battle-end';
import { enterSaw } from './hazard';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import {
  fieldTokenById,
  fieldTokenPosition,
  moveFieldToken,
  moveParticipant,
  positionOf,
} from './participants';

export type Displaceable =
  | { kind: 'creature'; id: string; weight: number; creature: BattleCreature }
  | { kind: 'object'; id: string; weight: number; token: BoardToken };

export function findDisplaceable(state: BattleBoardView, id: string): Displaceable | null {
  const creature = creatureById(state, id);
  if (creature && isAlive(creature)) {
    return { kind: 'creature', id, weight: creature.weight, creature };
  }
  const token = fieldTokenById(state, id);
  const weight = token ? pushWeightOf(token) : null;
  return token && weight !== null ? { kind: 'object', id, weight, token } : null;
}

function displaceableAt(state: BattleBoardView, target: Displaceable): IHexCoordinates {
  return target.kind === 'creature'
    ? positionOf(state, target.creature)
    : fieldTokenPosition(target.token);
}

export function pushTarget(
  state: BattleState,
  actor: BattleCreature,
  target: Displaceable,
): IHexCoordinates | null {
  const at = displaceableAt(state, target);
  const next = hexInDirection(at, directionIndex(positionOf(state, actor), at));
  return isFreeHex(state, next) ? next : null;
}

function validateGrip(
  state: BattleBoardView,
  actor: BattleCreature,
  target: Displaceable | null,
): BattleRejection | null {
  if (!target || target.id === actor.id) return reject('NOT_AN_ENEMY');
  if (target.kind === 'creature' && target.creature.side === actor.side)
    return reject('NOT_AN_ENEMY');
  if (battleDistance(positionOf(state, actor), displaceableAt(state, target)) !== 1)
    return reject('NOT_ADJACENT');
  if (actor.force < target.weight) return reject('TOO_HEAVY');
  return null;
}

export function validatePush(
  state: BattleState,
  actor: BattleCreature,
  target: Displaceable | null,
): BattleRejection | null {
  const refused = validateGrip(state, actor, target);
  if (refused) return refused;
  return pushTarget(state, actor, target!) ? null : reject('NO_SPACE');
}

function setPos(state: BattleState, target: Displaceable, hex: IHexCoordinates): void {
  if (target.kind === 'creature') moveParticipant(state, target.creature, hex);
  else moveFieldToken(state, target.token, hex);
}

function slideOnOil(
  state: BattleState,
  target: Displaceable,
  at: IHexCoordinates,
  dir: number,
): IHexCoordinates | null {
  if (terrainAt(state, at) !== 'oil') return null;
  const next = hexInDirection(at, dir);
  return isFreeHex(state, next, target.id) ? next : null;
}

function settle(
  state: BattleState,
  actor: BattleCreature,
  target: Displaceable,
  startHex: IHexCoordinates,
  steps: IHexCoordinates[],
  atMs: number,
  rules: BattleRules,
): DomainEvent[] {
  const last = steps[steps.length - 1];
  const slid = slideOnOil(
    state,
    target,
    last,
    directionIndex(steps.length > 1 ? steps[steps.length - 2] : startHex, last),
  );
  if (slid) setPos(state, target, slid);
  const path = slid ? [...steps, slid] : steps;
  const final = path[path.length - 1];
  const fell = heightAt(state, startHex) > heightAt(state, final);

  const events: DomainEvent[] = [
    {
      type: 'DISPLACED',
      payload: { targetId: target.id, mode: 'push', from: startHex, path, slid: !!slid, fell },
    },
  ];
  if (target.kind !== 'creature') return events;
  if (fell) events.push(...damageAndCheckBattleEnd(state, target.creature, rules.fallDamage));
  if (!isAlive(target.creature) || !isHazardHex(state, final)) return events;
  const backHex = path.length > 1 ? path[path.length - 2] : startHex;
  return [
    ...events,
    ...enterSaw(state, target.creature, backHex, positionOf(state, actor), atMs, rules),
  ];
}

export function resolvePush(
  state: BattleState,
  actor: BattleCreature,
  target: Displaceable,
  atMs: number,
  rules: BattleRules,
): DomainEvent[] {
  const startHex = { ...displaceableAt(state, target) };
  const first = pushTarget(state, actor, target);
  if (!first)
    return [{ type: 'DISPLACE_FAILED', payload: { targetId: target.id, reason: 'NO_SPACE' } }];
  setPos(state, target, first);
  return settle(state, actor, target, startHex, [first], atMs, rules);
}
