import type { DomainEvent } from '../commands/types';
import type { BattleRules } from './battle-content';
import type { BattleCreature, BattleState } from './battle-state';
import { heightAt, isFreeHex, terrainAt, type BattleBoardView } from './battle-board';
import { compareBattleHexes, hexNeighbours, isAdjacentHex } from './hex-battle-geom';
import { reject, spendTurnWill, type BattleRejection } from './battle-rejection';
import { enterSaw } from './hazard';
import { endTurnIfActiveFell } from './turn';
import { collectStep, inCollectPhase } from './collect';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
import { parseCoordinateKey } from '../boards/board-cell-map';

export function stepCost(
  state: BattleBoardView,
  from: IHexCoordinates,
  to: IHexCoordinates,
  rules: BattleRules,
): number {
  if (terrainAt(state, to) === 'rubble') return rules.step.rubble;
  const rise = heightAt(state, to) - heightAt(state, from);
  if (rise > 0) return rules.step.climb;
  if (rise < 0) return rules.step.descend;
  return rules.step.floor;
}

export function moveCreature(
  state: BattleState,
  mover: BattleCreature,
  hex: IHexCoordinates,
  atMs: number,
  rules: BattleRules,
): DomainEvent[] | BattleRejection {
  if (!isAdjacentHex(mover.pos, hex)) return reject('NOT_ADJACENT');
  if (!isFreeHex(state, hex)) return reject('HEX_BLOCKED');
  if (inCollectPhase(state)) return collectStep(state, mover, hex);

  const cost = stepCost(state, mover.pos, hex, rules);
  const refused = spendTurnWill(state, cost);
  if (refused) return refused;

  const from = mover.pos;
  mover.pos = { ...hex };
  state.undo.push({ from, to: { ...hex }, cost });
  const moved: DomainEvent = {
    type: 'CREATURE_MOVED',
    payload: { creatureId: mover.id, from, to: mover.pos, cost, willLeft: state.turnWill },
  };
  if (terrainAt(state, hex) !== 'saw') return [moved];
  state.undo = [];
  return [
    moved,
    ...enterSaw(state, mover, from, undefined, atMs, rules),
    ...endTurnIfActiveFell(state, rules),
  ];
}

export function undoStep(
  state: BattleState,
  mover: BattleCreature,
): DomainEvent[] | BattleRejection {
  const last = state.undo.pop();
  if (!last) return reject('NOTHING_TO_UNDO');
  mover.pos = { ...last.from };
  state.turnWill += last.cost;
  return [
    {
      type: 'MOVE_UNDONE',
      payload: { creatureId: mover.id, from: last.to, to: last.from, refund: last.cost },
    },
  ];
}

export interface PathNode {
  cost: number;
  prev: string | null;
}

export function cheapestPaths(
  state: BattleBoardView,
  mover: BattleCreature,
  rules: BattleRules,
): Map<string, PathNode> {
  const nodes = new Map<string, PathNode>([[coordinateKey(mover.pos), { cost: 0, prev: null }]]);
  const open = [coordinateKey(mover.pos)];
  while (open.length) {
    open.sort(
      (a, b) =>
        nodes.get(a)!.cost - nodes.get(b)!.cost ||
        compareBattleHexes(parseCoordinateKey(a), parseCoordinateKey(b)),
    );
    const currentKey = open.shift()!;
    const current = parseCoordinateKey(currentKey);
    for (const next of hexNeighbours(current)) {
      if (!isFreeHex(state, next, mover.id) || terrainAt(state, next) === 'saw') continue;
      const cost = nodes.get(currentKey)!.cost + stepCost(state, current, next, rules);
      const known = nodes.get(coordinateKey(next));
      if (known && known.cost <= cost) continue;
      nodes.set(coordinateKey(next), { cost, prev: currentKey });
      open.push(coordinateKey(next));
    }
  }
  return nodes;
}

export function pathTo(nodes: Map<string, PathNode>, target: IHexCoordinates): IHexCoordinates[] {
  let key = coordinateKey(target);
  if (!nodes.has(key)) return [];
  const path: IHexCoordinates[] = [];
  let prev = nodes.get(key)!.prev;
  while (prev !== null) {
    path.unshift(parseCoordinateKey(key));
    key = prev;
    prev = nodes.get(key)!.prev;
  }
  return path;
}
