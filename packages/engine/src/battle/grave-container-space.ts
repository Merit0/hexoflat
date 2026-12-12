import {
  emptiedContainer,
  type ContainerSpace,
  type ContainerState,
  type SpaceApplied,
} from '../containers';
import { applySpreadPlan, lootNeighbours } from '../loot';
import { withToken } from '../tokens/token-entry';
import { isAlive, isFreeHex } from './battle-board';
import type { BattleCreature, BattleState, CollectState, Grave } from './battle-state';
import { createGraveContainer } from './grave-contents';
import { battleStableKey, sameHex } from './hex-battle-geom';
import { axialToOffset, offsetToAxial } from '../utils/hex-utils';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import {
  moveParticipant,
  participantById,
  positionOf,
  setParticipantContainer,
} from './participants';

export type GraveCommandRefusal = 'BATTLE_ENDED' | 'NOT_YOUR_TURN';

export function graveAt(collect: CollectState, hex: IHexCoordinates): Grave | null {
  return collect.graves.find((grave) => sameHex(grave.hex, hex)) ?? null;
}

function graveOf(state: BattleState, hex: IHexCoordinates): Grave | null {
  return state.collect ? graveAt(state.collect, hex) : null;
}

export function collectActorRefusal(
  state: BattleState,
  actor: BattleCreature,
): GraveCommandRefusal | null {
  if (!state.collect) return 'BATTLE_ENDED';
  if (actor.side !== 'heroes' || !isAlive(actor)) return 'NOT_YOUR_TURN';
  return null;
}

function creatureOf(state: BattleState, id: string): BattleCreature {
  return participantById(state, id)!;
}

export function graveSpace(): ContainerSpace<BattleState, IHexCoordinates, GraveCommandRefusal> {
  return {
    preconditions: (state, actorId) => collectActorRefusal(state, creatureOf(state, actorId)),
    actorAt: (state, actorId) => offsetToAxial(positionOf(state, creatureOf(state, actorId))),
    standsOnContainer: (state, actorId) =>
      !!graveOf(state, positionOf(state, creatureOf(state, actorId))),
    containerAt: (state, target): ContainerState | null => {
      const grave = graveOf(state, target);
      if (!grave) return null;
      return {
        id: battleStableKey(grave.hex),
        kind: 'grave',
        at: offsetToAxial(grave.hex),
        contents: grave.container?.contents ?? null,
        status: grave.container?.status ?? (grave.examined ? 'empty' : 'full'),
      };
    },
    neighbours: (state, container) =>
      lootNeighbours(container.at, (hex) => isFreeHex(state, axialToOffset(hex))),
    rollContents: (state, container) =>
      createGraveContainer(state, graveOf(state, axialToOffset(container.at))!).contents!,
    apply: (state, actorId, container, outcome, bag): SpaceApplied => {
      const actor = creatureOf(state, actorId);
      const grave = graveOf(state, axialToOffset(container.at))!;
      const from = offsetToAxial(positionOf(state, actor));
      grave.examined = true;
      setParticipantContainer(state, grave.id, emptiedContainer(outcome.container));
      if (outcome.nothing) return { opened: { from, placed: [], toBag: [] }, events: [] };
      moveParticipant(state, actor, grave.hex);
      const items = state.collect!.items;
      const applied = applySpreadPlan(outcome.plan, bag, (place) => {
        items.push(
          withToken(
            { hex: axialToOffset(place.hex), itemKey: place.itemKey, amount: place.amount },
            place.token,
          ),
        );
        return { hex: { ...place.hex }, itemKey: place.itemKey, amount: place.amount };
      });
      return { opened: { from, placed: applied.placed, toBag: applied.toBag }, events: [] };
    },
    refusalEvents: () => [],
  };
}
