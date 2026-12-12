import { itemShieldBase } from '@hexoflat/engine/battle/shield-stats';
import { usePriceFor } from '@hexoflat/engine/inventory/use-price';
import { battleHeroStats } from '@hexoflat/engine/battle/hero-stats';
import type { BattleRules } from '@hexoflat/engine/battle/battle-content';
import {
  type BattleCreatureView as BattleCreature,
  type BattleHand,
  type BattleItem,
} from '@hexoflat/engine/battle/battle-state';
import type { BattleProjection } from '@hexoflat/engine/battle/projection';
import { isAlive, livingCreatureAt, terrainAt } from '@hexoflat/engine/battle/battle-board';
import { shieldCapacity } from '@hexoflat/engine/battle/defend';
import { hexNeighbours, isAdjacentHex, sameHex } from '@hexoflat/engine/battle/hex-battle-geom';
import { reachRefusal, strikingItem } from '@hexoflat/engine/battle/strike';
import { hexobjectOfBattleItem } from '@hexoflat/engine/battle/battle-catalogue';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { controlledHero } from './battle-board-tap';
import { collectHero, collectToolTarget, deadEnemyAt } from './battle-collect';
import { effectiveTarget } from './battle-target';
import type { BattleStage } from './battle-stage';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';

export type BattleToolAction = 'attack' | 'block' | 'unblock' | 'use' | 'eye' | 'take';

export interface BattleToolHex {
  heroHex: IHexCoordinates;
  at: IHexCoordinates;
  hand: BattleHand;
  toolKey: string;
  action: BattleToolAction | null;
  targetId: string | null;
  canAfford: boolean;
  price: number;
}

export interface BattleToolInput {
  projection: BattleProjection | null;
  localHeroIds: readonly string[];
  ui: {
    stage: BattleStage;
    hand: BattleHand | null;
    toolAt: IHexCoordinates | null;
    selectedId?: string | null;
  };
  rules: BattleRules;
}

export function battleToolKey(item: BattleItem | null): string {
  if (!item) return HEXOBJECT_KEYS.HAND;
  return hexobjectOfBattleItem(item.key) ?? HEXOBJECT_KEYS.HAND;
}

function foeAt(
  view: BattleProjection,
  self: BattleCreature,
  hex: IHexCoordinates,
): BattleCreature | null {
  const creature = livingCreatureAt(view, hex);
  return creature && creature.side !== self.side ? creature : null;
}

function ringOf(view: BattleProjection, self: BattleCreature): IHexCoordinates[] {
  return view.pending.filter((s) => s.targetId === self.id).flatMap((s) => s.ring);
}

function inRing(view: BattleProjection, self: BattleCreature, hex: IHexCoordinates): boolean {
  return ringOf(view, self).some((h) => sameHex(h, hex));
}

function toolAnchor(
  view: BattleProjection,
  self: BattleCreature,
  preferred: IHexCoordinates | null,
  item: BattleItem | null,
): IHexCoordinates | null {
  if (preferred && (isAdjacentHex(self.pos, preferred) || foeAt(view, self, preferred))) {
    return preferred;
  }
  const around = hexNeighbours(self.pos).filter((hex) => terrainAt(view, hex) !== null);
  if (itemShieldBase(item).sides > 0) return around.find((hex) => inRing(view, self, hex)) ?? null;
  if (!item || item.power) return around.find((hex) => foeAt(view, self, hex)) ?? around[0] ?? null;
  return around[0] ?? null;
}

export function strikeHands(
  view: BattleProjection,
  self: BattleCreature,
  rules: BattleRules,
): BattleHand[] {
  return (['right', 'left'] as BattleHand[]).filter(
    (hand) => !!strikingItem(self, hand, rules) && !view.struckHands.includes(hand),
  );
}

export function weaponHandsLeft(
  view: Pick<BattleProjection, 'struckHands'>,
  self: Pick<BattleCreature, 'hands'>,
): BattleHand[] {
  return (['right', 'left'] as BattleHand[]).filter(
    (hand) => !!self.hands[hand]?.power && !view.struckHands.includes(hand),
  );
}

interface Decision {
  action: BattleToolAction | null;
  targetId: string | null;
  price: number;
}

function attackDecision(
  view: BattleProjection,
  self: BattleCreature,
  hand: BattleHand,
  at: IHexCoordinates,
  rules: BattleRules,
  chosenId: string | null,
): Decision {
  const foe = foeAt(view, self, at);
  const ready = strikeHands(view, self, rules).includes(hand);
  const weapon = strikingItem(self, hand, rules);
  const reachable =
    !!foe &&
    !!weapon &&
    !reachRefusal(view, self, foe, weapon, Math.max(0, view.turnWill - rules.strike), rules);
  const allowed = !chosenId || foe?.id === chosenId;
  return foe && ready && reachable && allowed
    ? { action: 'attack', targetId: foe.id, price: rules.strike }
    : { action: null, targetId: null, price: 0 };
}

function blockDecision(
  view: BattleProjection,
  self: BattleCreature,
  at: IHexCoordinates,
  rules: BattleRules,
): Decision {
  if (view.placedShields.some((hex) => sameHex(hex, at)))
    return { action: 'unblock', targetId: null, price: 0 };
  const open = inRing(view, self, at) && view.placedShields.length < shieldCapacity(self, rules);
  return open
    ? { action: 'block', targetId: null, price: 0 }
    : { action: null, targetId: null, price: 0 };
}

const NO_ACTION: Decision = { action: null, targetId: null, price: 0 };

function useDecision(item: BattleItem, self: BattleCreature): Decision {
  return item.usePrice
    ? { action: 'use', targetId: null, price: usePriceFor(item, battleHeroStats(self)) }
    : NO_ACTION;
}

function decide(
  view: BattleProjection,
  self: BattleCreature,
  hand: BattleHand,
  at: IHexCoordinates,
  rules: BattleRules,
  chosenId: string | null,
): Decision {
  const item = self.hands[hand];
  if (!item || item.power) return attackDecision(view, self, hand, at, rules, chosenId);
  if (itemShieldBase(item).sides > 0) return blockDecision(view, self, at, rules);
  return useDecision(item, self);
}

function defaultAnchor(
  self: BattleCreature,
  target: BattleCreature | null,
  chosen: boolean,
): IHexCoordinates | null {
  if (!target) return null;
  return chosen || isAdjacentHex(self.pos, target.pos) ? target.pos : null;
}

function buildCollectToolHex(input: BattleToolInput): BattleToolHex | null {
  const view = input.projection;
  const self = collectHero(view, input.localHeroIds);
  if (!view || !self || input.ui.stage !== 'action' || !input.ui.hand) return null;
  const target = collectToolTarget(view, self, input.ui.toolAt);
  if (!target) return null;
  return {
    heroHex: { ...self.pos },
    at: target.at,
    hand: input.ui.hand,
    toolKey: HEXOBJECT_KEYS.HAND,
    action: target.action,
    targetId: null,
    canAfford: true,
    price: 0,
  };
}

function eyeOverFallen(
  decision: Decision,
  view: BattleProjection,
  at: IHexCoordinates,
  hand: BattleHand,
  self: BattleCreature,
): Decision {
  const bare = itemShieldBase(self.hands[hand]).sides === 0;
  if (decision.action || !bare || !deadEnemyAt(view, at)) return decision;
  return { action: 'eye', targetId: null, price: 0 };
}

export function buildBattleToolHex(input: BattleToolInput): BattleToolHex | null {
  const view = input.projection;
  if (collectHero(view, input.localHeroIds)) return buildCollectToolHex(input);
  const self = controlledHero(view, input.localHeroIds);
  const blocking = view?.phase === 'defend' && view.reaction?.stage === 'block';
  if (
    !view ||
    !self ||
    !isAlive(self) ||
    (view.phase !== 'act' && !blocking) ||
    input.ui.stage !== 'action'
  )
    return null;
  const hand = input.ui.hand;
  if (!hand) return null;
  const item = self.hands[hand];
  const target = effectiveTarget(view, self, input.ui.selectedId);
  const striking = !item || !!item.power;
  const at = toolAnchor(
    view,
    self,
    input.ui.toolAt ??
      defaultAnchor(self, striking ? target : null, target?.id === input.ui.selectedId),
    item,
  );
  if (!at) return null;
  const chosenId = target && target.id === input.ui.selectedId ? target.id : null;
  const decision = eyeOverFallen(
    decide(view, self, hand, at, input.rules, chosenId),
    view,
    at,
    hand,
    self,
  );
  return {
    heroHex: { ...self.pos },
    at: { ...at },
    hand,
    toolKey: battleToolKey(item),
    action: decision.action,
    targetId: decision.targetId,
    canAfford: view.turnWill >= decision.price,
    price: decision.price,
  };
}
