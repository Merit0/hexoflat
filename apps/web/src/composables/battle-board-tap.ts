import type { BattleRules } from '@hexoflat/engine/battle/battle-content';
import type { BattleAction } from '@hexoflat/engine/battle/battle-commands';
import type { BattleCreatureView as BattleCreature } from '@hexoflat/engine/battle/battle-state';
import { creatureById, isHazardHex, livingCreatureAt } from '@hexoflat/engine/battle/battle-board';
import { hexNeighbours, sameHex } from '@hexoflat/engine/battle/hex-battle-geom';
import { cheapestPaths, pathTo, stepCost } from '@hexoflat/engine/battle/movement';
import type { BattleProjection } from '@hexoflat/engine/battle/projection';
import { aimOptions } from '@hexoflat/engine/battle/reaction';
import { collectHero, collectRoute } from './battle-collect';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';

export type BattleUiMode = 'move' | 'strike' | 'push' | 'swap';

export interface BattleTapInput {
  projection: BattleProjection | null;
  localHeroIds: readonly string[];
  mode: BattleUiMode;
  hex: IHexCoordinates;
  rules: BattleRules;
}

export function controlledHero(
  view: BattleProjection | null,
  localHeroIds: readonly string[],
): BattleCreature | null {
  if (!view || view.task || view.phase === 'ended') return null;
  const active = creatureById(view, view.activeId);
  return active && localHeroIds.includes(active.id) ? active : null;
}

function defendTap(
  view: BattleProjection,
  self: BattleCreature,
  hex: IHexCoordinates,
): BattleAction[] {
  if (view.placedShields.some((h) => sameHex(h, hex))) return [{ kind: 'remove-shield', hex }];
  const inRing = view.pending
    .filter((s) => s.targetId === self.id)
    .some((s) => s.ring.some((h) => sameHex(h, hex)));
  return inRing ? [{ kind: 'place-shield', hex }] : [];
}

export interface BattleMoveRoute {
  path: IHexCoordinates[];
  cost: number;
}

export interface BattleMovePreview extends BattleMoveRoute {
  reachable: boolean;
}

function cheapestRoute(
  view: BattleProjection,
  self: BattleCreature,
  hex: IHexCoordinates,
  rules: BattleRules,
): BattleMoveRoute | null {
  if (sameHex(self.pos, hex)) return null;
  const nodes = cheapestPaths(view, self, rules);
  const direct = nodes.get(coordinateKey(hex));
  if (direct) return { path: pathTo(nodes, hex), cost: direct.cost };
  if (!isHazardHex(view, hex) || livingCreatureAt(view, hex)) return null;
  let best: BattleMoveRoute | null = null;
  for (const from of hexNeighbours(hex)) {
    const node = nodes.get(coordinateKey(from));
    if (!node) continue;
    const cost = node.cost + stepCost(view, from, hex, rules);
    if (!best || cost < best.cost) best = { path: [...pathTo(nodes, from), hex], cost };
  }
  return best;
}

function stepsTo(
  view: BattleProjection,
  self: BattleCreature,
  hex: IHexCoordinates,
  rules: BattleRules,
): IHexCoordinates[] {
  const route = cheapestRoute(view, self, hex, rules);
  return route && route.cost <= view.turnWill ? route.path : [];
}

export function battleMovePreview(input: BattleTapInput): BattleMovePreview | null {
  const view = input.projection;
  const walker = collectHero(view, input.localHeroIds);
  if (view && walker) {
    const path = input.mode === 'move' ? collectRoute(view, walker, input.hex) : [];
    return path.length ? { path, cost: 0, reachable: true } : null;
  }
  const self = controlledHero(view, input.localHeroIds);
  if (!view || !self || view.phase !== 'act' || input.mode !== 'move') return null;
  const route = cheapestRoute(view, self, input.hex, input.rules);
  return route ? { ...route, reachable: route.cost <= view.turnWill } : null;
}

function targetTap(view: BattleProjection, input: BattleTapInput): BattleAction[] {
  const target = livingCreatureAt(view, input.hex);
  if (!target || target.side === view.viewer) return [];
  if (input.mode === 'push') return [{ kind: 'push', targetId: target.id }];
  return [];
}

export function aimHexes(
  view: BattleProjection,
  self: BattleCreature,
  rules: BattleRules,
): IHexCoordinates[] {
  if (view.reaction?.stage !== 'aim') return [];
  const strike = view.pending.find((s) => s.attackerId === self.id);
  return strike ? aimOptions(view, self, strike, view.turnWill, rules, view.reaction.ranged) : [];
}

export function battleTapActions(input: BattleTapInput): BattleAction[] {
  const view = input.projection;
  const walker = collectHero(view, input.localHeroIds);
  if (view && walker) {
    return collectRoute(view, walker, input.hex).map((hex) => ({ kind: 'move', hex }));
  }
  const self = controlledHero(view, input.localHeroIds);
  if (!view || !self) return [];
  if (view.reaction?.stage === 'aim') {
    const chosen = aimHexes(view, self, input.rules).find((h) => sameHex(h, input.hex));
    return chosen ? [{ kind: 'aim', hex: chosen }] : [];
  }
  if (view.phase === 'defend') return defendTap(view, self, input.hex);
  if (input.mode === 'move') {
    return stepsTo(view, self, input.hex, input.rules).map((hex) => ({ kind: 'move', hex }));
  }
  return targetTap(view, input);
}
