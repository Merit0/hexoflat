import { dimensionOfTokenType, type EDimension } from '../dimensions/dimensions';
import type { DomainEvent } from '../commands/types';
import type {
  BattlePlacement,
  BattleSide,
  BattleState,
  BattleSnapshot,
  GroundItem,
  PendingStrike,
} from './battle-state';
import { lootLeft } from './collect';
import { creatureById } from './battle-board';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';

import { fieldOf, participantsOf, participantSnapshot, shieldsOf } from './participants';

export type ProjectedStrike = Omit<PendingStrike, 'fromHex'> & { fromHex: IHexCoordinates | null };
type HiddenFields =
  | 'pending'
  | 'seed'
  | 'reaction'
  | 'taskHistory'
  | 'wounds'
  | 'turnClockMs'
  | 'lootEnabled'
  | 'fallen'
  | 'collect'
  | 'tokenSecret'
  | 'dropContext'
  | 'enemyLootTiers'
  | 'critOverride'
  | 'uniqueDropOverride'
  | 'placement';
export interface ProjectedCollect {
  graves: { hex: IHexCoordinates; examined: boolean }[];
  items: GroundItem[];
}
export type BattleProjection = Omit<BattleSnapshot, HiddenFields> & {
  viewer: BattleSide;
  dimension?: EDimension;
  placement?: Pick<BattlePlacement, 'biome'>;
  collect?: ProjectedCollect;
  lootLeft?: boolean;
  pending: ProjectedStrike[];
  shieldsRaised: boolean;
  reaction?: {
    stage: 'block' | 'aim';
    attackerId: string;
    defenderId: string;
    deadlineMs: number;
    ranged: boolean;
  };
};

function attackerSide(state: BattleState, attackerId: string): BattleSide | null {
  return creatureById(state, attackerId)?.side ?? null;
}

function projectStrike(
  state: BattleState,
  strike: PendingStrike,
  viewer: BattleSide,
): ProjectedStrike {
  const own = attackerSide(state, strike.attackerId) === viewer;
  return { ...strike, fromHex: own ? { ...strike.fromHex } : null };
}

function publicPart(state: BattleState, viewer: BattleSide): Omit<BattleSnapshot, HiddenFields> {
  const { id, seed, boardId: _, ...control } = state;
  const copy: Partial<BattleSnapshot> = {
    id,
    seed,
    field: fieldOf(state),
    creatures: participantsOf(state).map((participant) => participantSnapshot(state, participant)),
    ...Object.fromEntries(
      Object.entries(structuredClone(control)).flatMap<[string, unknown]>(([key, value]) =>
        key === 'struckHands'
          ? [
              [key, value],
              ['placedShields', shieldsOf(state)],
            ]
          : [[key, value]],
      ),
    ),
  };
  delete copy.seed;
  delete copy.pending;
  delete copy.reaction;
  delete copy.taskHistory;
  delete copy.wounds;
  delete copy.turnClockMs;
  delete copy.dropContext;
  delete copy.enemyLootTiers;
  delete copy.tokenSecret;
  delete copy.critOverride;
  delete copy.uniqueDropOverride;
  delete copy.lootEnabled;
  delete copy.fallen;
  delete copy.collect;
  delete copy.placement;
  if (copy.task) copy.task = { ...copy.task, answer: 0 };
  copy.creatures = copy.creatures?.map((creature) =>
    creature.side === viewer ? creature : { ...creature, bag: [] },
  );
  if (creatureById(state, state.activeId)?.side !== viewer) copy.undo = [];
  return copy as Omit<BattleSnapshot, HiddenFields>;
}

function collectPart(state: BattleState): Pick<BattleProjection, 'collect' | 'lootLeft'> {
  if (!state.collect) return {};
  return {
    collect: {
      graves: state.collect.graves.map((grave) => ({
        hex: { ...grave.hex },
        examined: grave.examined,
      })),
      items: state.collect.items.map((item) => ({ ...item, hex: { ...item.hex } })),
    },
    lootLeft: lootLeft(state.collect),
  };
}

function hidesActiveShields(state: BattleState, viewer: BattleSide): boolean {
  const acting = state.phase === 'act' || !!state.reaction;
  return acting && creatureById(state, state.activeId)?.side !== viewer;
}

function aimView(state: BattleState, view: BattleProjection, viewer: BattleSide): BattleProjection {
  const reaction = state.reaction!;
  const defenderSide = creatureById(state, reaction.defenderId)?.side;
  if (viewer === defenderSide) {
    return { ...view, placedShields: reaction.shields.map((hex) => ({ ...hex })) };
  }
  return { ...view, shieldsRaised: reaction.shields.length > 0 };
}

export function projectBattleForViewer(state: BattleState, viewer: BattleSide): BattleProjection {
  const pending = state.pending.map((s) => projectStrike(state, s, viewer));
  const reaction = state.reaction
    ? {
        stage: state.reaction.stage,
        attackerId: state.reaction.attackerId,
        defenderId: state.reaction.defenderId,
        deadlineMs: state.reaction.deadlineMs,
        ranged: state.reaction.ranged,
      }
    : undefined;
  const view = {
    ...publicPart(state, viewer),
    viewer,
    ...(state.dropContext ? { dimension: dimensionOfTokenType(state.dropContext.tokenType) } : {}),
    ...(state.placement ? { placement: { biome: state.placement.biome } } : {}),
    pending,
    reaction,
    shieldsRaised: false,
    ...collectPart(state),
  };
  if (state.reaction?.stage === 'aim') return aimView(state, view, viewer);
  return hidesActiveShields(state, viewer)
    ? { ...view, placedShields: [], shieldsRaised: shieldsOf(state).length > 0 }
    : view;
}

export function projectBattleEvent(
  state: BattleState,
  event: DomainEvent,
  viewer: BattleSide,
): DomainEvent {
  if (event.type === 'SHIELD_PLACED' || event.type === 'SHIELD_REMOVED') {
    const shield = event.payload as { creatureId: string };
    if (creatureById(state, shield.creatureId)?.side === viewer) return event;
    return { type: event.type, payload: { creatureId: shield.creatureId } };
  }
  if (event.type === 'REACTION_AIMING') {
    const aiming = event.payload as { attackerId: string; options: IHexCoordinates[] };
    if (attackerSide(state, aiming.attackerId) === viewer) return event;
    return { type: event.type, payload: { ...aiming, options: [] } };
  }
  if (event.type !== 'STRIKE_DEALT') return event;
  const payload = event.payload as { attackerId: string; fromHex: IHexCoordinates };
  if (attackerSide(state, payload.attackerId) === viewer) return event;
  return { type: event.type, payload: { ...payload, fromHex: null } };
}
