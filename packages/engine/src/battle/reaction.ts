import type { DomainEvent } from '../commands/types';
import type { BattleRules } from './battle-content';
import type { BattleCreature, BattleHand, BattleState, PendingStrike } from './battle-state';
import { creatureById, isAlive } from './battle-board';
import { damageAndCheckBattleEnd } from './battle-end';
import { resolveStrike } from './strike-pipeline';
import { battleHeroStats } from './hero-stats';
import { trophyBonusFor } from './trophy-bonus';
import { healBlockedStrike } from './heal-on-block';
import { isAdjacentHex, sameHex } from './hex-battle-geom';
import { cheapestPaths, moveCreature, pathTo } from './movement';
import { reject, type BattleRejection } from './battle-rejection';
import { isRangedStrike, reachableRing, strikePower, strikingItem } from './strike';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { participantsOf, positionOf, setShields, shieldsOf } from './participants';

export function openReaction(
  state: BattleState,
  attacker: BattleCreature,
  defender: BattleCreature,
  hand: BattleHand,
  atMs: number,
  rules: BattleRules,
): DomainEvent[] {
  const deadlineMs = atMs + rules.blockWindowMs;
  state.reaction = {
    stage: 'block',
    attackerId: attacker.id,
    defenderId: defender.id,
    hand,
    ranged: isRangedStrike(state, strikingItem(attacker, hand, rules), attacker, defender),
    deadlineMs,
    shields: [],
    resume: {
      phase: state.phase,
      turnWill: state.turnWill,
      placedShields: shieldsOf(state),
      struckHands: state.struckHands,
      undo: state.undo,
    },
  };
  state.activeId = defender.id;
  state.phase = 'defend';
  setShields(state, []);
  state.struckHands = [];
  state.undo = [];
  state.turnWill = 0;
  return [
    {
      type: 'REACTION_OPENED',
      payload: { defenderId: defender.id, attackerId: attacker.id, deadlineMs },
    },
  ];
}

function restoreAttacker(state: BattleState): void {
  const reaction = state.reaction!;
  const { resume } = reaction;
  setShields(state, []);
  state.activeId = reaction.attackerId;
  state.phase = resume.phase;
  state.turnWill = resume.turnWill;
  setShields(state, resume.placedShields);
  state.struckHands = resume.struckHands;
  state.undo = resume.undo;
}

export function aimOptions(
  state: Parameters<typeof cheapestPaths>[0],
  attacker: BattleCreature,
  strike: Pick<PendingStrike, 'targetId' | 'ring'>,
  willLeft: number,
  rules: BattleRules,
  ranged: boolean,
): IHexCoordinates[] {
  if (!creatureById(state, strike.targetId)) return [];
  if (ranged) return strike.ring.map((hex) => ({ ...hex }));
  return reachableRing(state, attacker, strike.ring, willLeft, rules);
}

function pendingOf(state: BattleState): PendingStrike | undefined {
  const reaction = state.reaction;
  return reaction ? state.pending.find((s) => s.attackerId === reaction.attackerId) : undefined;
}

function sweepAround(
  state: BattleState,
  attacker: BattleCreature,
  target: BattleCreature,
  hand: BattleHand,
  strike: PendingStrike,
  rules: BattleRules,
): DomainEvent[] {
  const weapon = strikingItem(attacker, hand, rules);
  if (weapon?.range) return [];
  const events: DomainEvent[] = [];
  const victims = participantsOf(state).filter(
    (c) =>
      c.side !== attacker.side &&
      c.id !== target.id &&
      isAlive(c) &&
      isAdjacentHex(positionOf(state, attacker), positionOf(state, c)),
  );
  for (const victim of victims) {
    if (state.phase === 'ended') break;
    const resolved = resolveStrike(
      {
        state,
        strike,
        attacker,
        target: victim,
        weapon,
        attackerStats: battleHeroStats(attacker),
        targetStats: battleHeroStats(victim),
        fromHex: { ...positionOf(state, attacker) },
        power: strikePower(state, attacker, victim, hand, rules),
        blocked: false,
        shields: [],
        sweep: true,
      },
      rules,
    );
    events.push(...resolved.events);
    if (attacker.side === 'enemies') {
      state.wounds[victim.id] = [
        ...(state.wounds[victim.id] ?? []),
        { ...positionOf(state, attacker) },
      ];
    }
    events.push(
      ...damageAndCheckBattleEnd(
        state,
        victim,
        resolved.result.damageDealt,
        trophyBonusFor(attacker, weapon),
      ),
    );
  }
  return events;
}

function resolveAt(
  state: BattleState,
  attacker: BattleCreature,
  fromHex: IHexCoordinates,
  atMs: number,
  rules: BattleRules,
): DomainEvent[] {
  const reaction = state.reaction!;
  const strike = pendingOf(state)!;
  const defender = creatureById(state, reaction.defenderId)!;
  const events: DomainEvent[] = [];
  if (!reaction.ranged && !sameHex(positionOf(state, attacker), fromHex)) {
    const nodes = cheapestPaths(state, attacker, rules);
    for (const step of pathTo(nodes, fromHex)) {
      events.push(...(moveCreature(state, attacker, step, atMs, rules) as DomainEvent[]));
    }
    state.undo = [];
  }
  const shields = reaction.shields;
  const blocked = shields.some((h) => sameHex(h, fromHex));
  const power = strikePower(state, attacker, defender, reaction.hand, rules);
  const weapon = strikingItem(attacker, reaction.hand, rules);
  const resolved = resolveStrike(
    {
      state,
      strike,
      attacker,
      target: defender,
      weapon,
      attackerStats: battleHeroStats(attacker),
      targetStats: battleHeroStats(defender),
      fromHex,
      power,
      blocked,
      shields,
    },
    rules,
  );
  state.pending = state.pending.filter((s) => s.id !== strike.id);
  state.reaction = undefined;
  if (!blocked && attacker.side === 'enemies') {
    state.wounds[defender.id] = [...(state.wounds[defender.id] ?? []), { ...fromHex }];
  }
  return [
    ...events,
    ...resolved.events,
    ...damageAndCheckBattleEnd(
      state,
      defender,
      resolved.result.damageDealt,
      trophyBonusFor(attacker, weapon),
    ),
    ...healBlockedStrike(defender, resolved.result),
    ...(reaction.ranged
      ? []
      : sweepAround(state, attacker, defender, reaction.hand, strike, rules)),
  ];
}

export function blockRefusal(state: BattleState): BattleRejection | null {
  return state.reaction?.stage === 'block' ? null : reject('WRONG_PHASE');
}

export function settleBlock(
  state: BattleState,
  defender: BattleCreature,
  atMs: number,
  rules: BattleRules,
): DomainEvent[] {
  const reaction = state.reaction!;
  reaction.shields = shieldsOf(state).map((hex) => ({ ...hex }));
  restoreAttacker(state);
  const attacker = creatureById(state, reaction.attackerId)!;
  const strike = pendingOf(state)!;
  const options = aimOptions(state, attacker, strike, state.turnWill, rules, reaction.ranged);
  if (reaction.shields.length === 0 || options.length < 2 || attacker.side === 'heroes') {
    return resolveAt(state, attacker, options[0] ?? positionOf(state, attacker), atMs, rules);
  }
  reaction.stage = 'aim';
  reaction.deadlineMs = atMs + rules.blockWindowMs;
  return [
    {
      type: 'REACTION_AIMING',
      payload: {
        attackerId: attacker.id,
        defenderId: defender.id,
        deadlineMs: reaction.deadlineMs,
        options,
        shieldCount: reaction.shields.length,
      },
    },
  ];
}

export function finishBlock(
  state: BattleState,
  defender: BattleCreature,
  atMs: number,
  rules: BattleRules,
): DomainEvent[] | BattleRejection {
  return blockRefusal(state) ?? settleBlock(state, defender, atMs, rules);
}

export function aimStrike(
  state: BattleState,
  attacker: BattleCreature,
  hex: IHexCoordinates,
  atMs: number,
  rules: BattleRules,
): DomainEvent[] | BattleRejection {
  const reaction = state.reaction;
  if (!reaction || reaction.stage !== 'aim') return reject('WRONG_PHASE');
  const strike = pendingOf(state)!;
  const options = aimOptions(state, attacker, strike, state.turnWill, rules, reaction.ranged);
  if (!options.some((h) => sameHex(h, hex))) return reject('NOT_AN_OPTION');
  return resolveAt(state, attacker, hex, atMs, rules);
}

export function aimTimeout(
  state: BattleState,
  attacker: BattleCreature,
  atMs: number,
  rules: BattleRules,
): DomainEvent[] | BattleRejection {
  const reaction = state.reaction;
  if (!reaction || reaction.stage !== 'aim') return reject('WRONG_PHASE');
  const strike = pendingOf(state)!;
  const options = aimOptions(state, attacker, strike, state.turnWill, rules, reaction.ranged);
  const here = positionOf(state, attacker);
  const stay = options.find((h) => sameHex(h, here)) ?? options[0] ?? strike.fromHex;
  return resolveAt(state, attacker, stay, atMs, rules);
}
