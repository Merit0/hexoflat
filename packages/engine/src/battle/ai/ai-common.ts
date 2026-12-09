import type { BattleRules } from '../battle-content';
import type { BattleAction } from '../battle-commands';
import type { BattleCreature, BattleHand } from '../battle-state';
import {
  creatureById,
  freeNeighbours,
  livingOnSide,
  strikeSideHexes,
  isHazardHex,
} from '../battle-board';
import { shieldCapacity } from '../defend';
import { aimOptions } from '../reaction';
import { reachableRing } from '../strike';
import {
  battleDistance,
  battleStableKey,
  compareBattleHexes,
  isAdjacentHex,
  sameHex,
} from '../hex-battle-geom';
import { cheapestPaths, pathTo, stepCost } from '../movement';
import type { BattleProjection } from '../projection';
import type { IHexCoordinates } from '../../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../../utils/hex-utils';
import { parseCoordinateKey } from '../../boards/board-cell-map';
import { hpOf, positionOf, shieldsOf } from '../participants';

export function activeSelf(view: BattleProjection): BattleCreature {
  return creatureById(view, view.activeId)!;
}

export function opponents(view: BattleProjection, self: BattleCreature): BattleCreature[] {
  return livingOnSide(view, self.side === 'heroes' ? 'enemies' : 'heroes');
}

export function readyHand(view: BattleProjection, self: BattleCreature): BattleHand | null {
  const free = (['right', 'left'] as BattleHand[]).filter((h) => !view.struckHands.includes(h));
  return free.find((h) => self.hands[h]?.power) ?? free.find((h) => !self.hands[h]) ?? null;
}

export function weakestFirst(creatures: BattleCreature[]): BattleCreature[] {
  return [...creatures].sort((a, b) => hpOf(a) - hpOf(b) || a.id.localeCompare(b.id));
}

export function distanceToFoes(
  view: BattleProjection,
  self: BattleCreature,
  hex: IHexCoordinates,
): number {
  return Math.min(
    ...opponents(view, self).map((foe) => battleDistance(positionOf(view, foe), hex)),
  );
}

const MAX_AROUND_ONE_FOE = 2;
const BOXED_IN_EXITS = 2;

export function isCrowdedAround(
  view: BattleProjection,
  self: BattleCreature,
  foe: BattleCreature,
): boolean {
  const at = positionOf(view, foe);
  const mates = livingOnSide(view, self.side).filter(
    (mate) => mate.id !== self.id && isAdjacentHex(positionOf(view, mate), at),
  );
  const exits = freeNeighbours(view, at).filter((hex) => !isHazardHex(view, hex)).length;
  return mates.length >= MAX_AROUND_ONE_FOE && exits > BOXED_IN_EXITS;
}

export function reachableFoes(
  view: BattleProjection,
  self: BattleCreature,
  rules: BattleRules,
): BattleCreature[] {
  const willLeft = view.turnWill - rules.strike;
  return weakestFirst(
    opponents(view, self).filter(
      (foe) =>
        !isCrowdedAround(view, self, foe) &&
        reachableRing(
          view,
          self,
          strikeSideHexes(view, positionOf(view, foe), self.id),
          willLeft,
          rules,
        ).length > 0,
    ),
  );
}

export function adjacentFoes(view: BattleProjection, self: BattleCreature): BattleCreature[] {
  const here = positionOf(view, self);
  return weakestFirst(
    opponents(view, self).filter((foe) => isAdjacentHex(positionOf(view, foe), here)),
  );
}

function affordableSteps(
  view: BattleProjection,
  self: BattleCreature,
  rules: BattleRules,
): IHexCoordinates[] {
  const here = positionOf(view, self);
  return freeNeighbours(view, here)
    .filter((hex) => !isHazardHex(view, hex))
    .filter((hex) => stepCost(view, here, hex, rules) <= view.turnWill);
}

export function retreatStep(
  view: BattleProjection,
  self: BattleCreature,
  rules: BattleRules,
  accept: (hex: IHexCoordinates) => boolean = () => true,
): BattleAction | null {
  if (view.undo.length > 0) return null;
  const here = distanceToFoes(view, self, positionOf(view, self));
  const away = (hex: IHexCoordinates) => distanceToFoes(view, self, hex);
  const options = affordableSteps(view, self, rules)
    .filter((hex) => away(hex) > here && accept(hex))
    .sort((a, b) => away(b) - away(a) || compareBattleHexes(a, b));
  return options[0] ? { kind: 'move', hex: options[0] } : null;
}

export function approachStep(
  view: BattleProjection,
  self: BattleCreature,
  rules: BattleRules,
  isGoal: (hex: IHexCoordinates) => boolean,
): BattleAction | null {
  const here = positionOf(view, self);
  if (isGoal(here)) return null;
  const nodes = cheapestPaths(view, self, rules);
  const goals = [...nodes.keys()]
    .filter((key) => isGoal(parseCoordinateKey(key)))
    .sort(
      (a, b) =>
        nodes.get(a)!.cost - nodes.get(b)!.cost ||
        compareBattleHexes(parseCoordinateKey(a), parseCoordinateKey(b)),
    );
  const path = goals[0] ? pathTo(nodes, parseCoordinateKey(goals[0])) : [];
  if (!path.length) return null;
  const cost = stepCost(view, here, path[0], rules);
  const reserve = rules.strike + rules.step.floor;
  return view.turnWill - cost >= reserve ? { kind: 'move', hex: path[0] } : null;
}

function shieldRank(
  standing: IHexCoordinates,
  ring: IHexCoordinates[],
  from: IHexCoordinates,
): number {
  const order = [...ring].sort(
    (a, b) => battleDistance(standing, a) - battleDistance(standing, b) || compareBattleHexes(a, b),
  );
  return order.findIndex((hex) => sameHex(hex, from));
}

export function hideStep(
  view: BattleProjection,
  self: BattleCreature,
  rules: BattleRules,
): BattleAction | null {
  const own = view.pending.filter((s) => s.attackerId === self.id && s.fromHex);
  if (!own.length) return retreatStep(view, self, rules);
  const nodes = cheapestPaths(view, self, rules);
  const score = (key: string) => {
    const hex = parseCoordinateKey(key);
    return Math.min(...own.map((s) => shieldRank(hex, s.ring, s.fromHex!)));
  };
  const away = (key: string) => distanceToFoes(view, self, parseCoordinateKey(key));
  const best = [...nodes.keys()]
    .filter((key) => nodes.get(key)!.cost <= view.turnWill)
    .sort(
      (a, b) =>
        score(b) - score(a) ||
        away(b) - away(a) ||
        nodes.get(a)!.cost - nodes.get(b)!.cost ||
        compareBattleHexes(parseCoordinateKey(a), parseCoordinateKey(b)),
    )[0];
  if (!best || best === coordinateKey(positionOf(view, self))) return null;
  return { kind: 'move', hex: pathTo(nodes, parseCoordinateKey(best))[0] };
}

function shieldCandidates(view: BattleProjection, self: BattleCreature): IHexCoordinates[] {
  const placed = shieldsOf(view);
  return view.pending
    .filter((strike) => strike.targetId === self.id)
    .flatMap((strike) => strike.ring)
    .filter((hex, i, all) => all.findIndex((h) => sameHex(h, hex)) === i)
    .filter((hex) => !placed.some((p) => sameHex(p, hex)))
    .sort((a, b) => shieldGuess(view, a) - shieldGuess(view, b) || compareBattleHexes(a, b));
}

function shieldGuess(view: BattleProjection, hex: IHexCoordinates): number {
  let hash = view.strikeSeq * 2654435761;
  for (const char of battleStableKey(hex)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 9973;
}

export function defendAction(
  view: BattleProjection,
  self: BattleCreature,
  rules: BattleRules,
): BattleAction {
  const placed = shieldsOf(view).length;
  const canShield = shieldCapacity(self, rules) > placed;
  const next = canShield ? shieldCandidates(view, self)[0] : undefined;
  if (next) return { kind: 'place-shield', hex: next };
  return placed ? { kind: 'reaction-timeout' } : { kind: 'take-hit' };
}

export function aimAction(
  view: BattleProjection,
  self: BattleCreature,
  rules: BattleRules,
): BattleAction | null {
  if (view.reaction?.stage !== 'aim' || view.reaction.attackerId !== self.id) return null;
  const strike = view.pending.find((s) => s.attackerId === self.id);
  if (!strike) return null;
  const options = aimOptions(view, self, strike, view.turnWill, rules, view.reaction.ranged);
  if (!options.length) return { kind: 'reaction-timeout' };
  return { kind: 'aim', hex: options[(view.strikeSeq + view.round) % options.length] };
}
