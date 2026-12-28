import type { DomainEvent } from '../commands/types';
import type HexMapModel from '../map/models/hex-map-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HeroState } from '../hero-movement/hero-state';
import type { KnowledgeState } from '../knowledge/state';
import type { InventoryState } from '../inventory/inventory-state';
import type { LocationKey } from '../registry/location-key';
import { approachDirection } from './approach-direction';
import type { Engagement, SquadRejection } from './engagement';
import { compositionKnown, findSquad, isAdjacent, type PlacedSquad } from './squad-state';
import { croupierOf } from '../world/game-boards';

export interface SquadWorld {
  map: HexMapModel;
  location?: { locationKey: LocationKey };
  heroes: Record<string, HeroState>;
  knowledge?: KnowledgeState;
  engagement?: Engagement;
  inventory?: InventoryState;
}

export interface SquadInput {
  heroId: string;
  atMs: number;
  squadId: string;
}

export type Outcome = { ok: true; events: DomainEvent[] } | { ok: false; reason: SquadRejection };

export const refuse = (reason: SquadRejection): Outcome => ({ ok: false, reason });
export const done = (events: DomainEvent[]): Outcome => ({ ok: true, events });

interface Target {
  hero: HeroState;
  placed: PlacedSquad;
}

function activeTarget(world: SquadWorld, input: SquadInput): Target | SquadRejection {
  if (world.engagement) return 'BATTLE_OPEN';
  const hero = world.heroes[input.heroId];
  if (!hero) return 'NO_HERO';
  const placed = findSquad(world.map, input.squadId);
  if (!placed) return 'UNKNOWN_SQUAD';
  if (!isAdjacent(hero.coordinates, placed.tile.coordinates)) return 'NOT_ADJACENT';
  return { hero, placed };
}

function heroesAround(heroes: SquadWorld['heroes'], at: IHexCoordinates): string[] {
  return Object.values(heroes)
    .filter((hero) => isAdjacent(hero.coordinates, at))
    .map((hero) => hero.id);
}

type BattleTarget = {
  squad: PlacedSquad['squad'];
  tile: { coordinates: IHexCoordinates };
};

export function planBattleRequest(
  heroes: SquadWorld['heroes'],
  squads: readonly [BattleTarget, ...BattleTarget[]],
  hero: HeroState,
  ambush: boolean,
): { engagement: Engagement; events: DomainEvent[] } {
  const [placed] = squads;
  const squadId = placed.squad.id;
  const squadIds = squads.map(({ squad }) => squad.id);
  const heroIds = heroesAround(heroes, placed.tile.coordinates);
  const engagement: Engagement = {
    squadId,
    squadIds,
    ambush,
    heroAt: { ...hero.coordinates },
    heroIds: [...new Set([...heroIds, hero.id])],
    startItems: {},
  };
  const approach = approachDirection(placed.tile.coordinates, hero.coordinates);
  const requested: DomainEvent = {
    type: 'BATTLE_REQUESTED',
    payload: { squadId, squadIds, ambush, approachDir: approach },
  };
  const events = ambush
    ? [{ type: 'AMBUSH', payload: { squadId, squadIds } }, requested]
    : [requested];
  return { engagement, events };
}

export function requestBattle(
  world: SquadWorld,
  squads: readonly [PlacedSquad, ...PlacedSquad[]],
  hero: HeroState,
  ambush: boolean,
): DomainEvent[] {
  const { engagement, events } = planBattleRequest(world.heroes, squads, hero, ambush);
  world.engagement = engagement;
  return events;
}

export function attackSquad(world: SquadWorld, input: SquadInput): Outcome {
  const target = activeTarget(world, input);
  if (typeof target === 'string') return refuse(target);
  return done(requestBattle(world, [target.placed], target.hero, false));
}

export function scoutSquad(world: SquadWorld, input: SquadInput): Outcome {
  const target = activeTarget(world, input);
  if (typeof target === 'string') return refuse(target);
  const { squad } = target.placed;
  if (compositionKnown(squad)) return refuse('ALREADY_SCOUTED');
  croupierOf(world.map).changeTokenState(world.map, squad.id, {
    ...squad,
    creature: { ...squad.creature, scouted: true },
  });
  return done([
    {
      type: 'SQUAD_SCOUTED',
      payload: { squadId: squad.id, members: [...squad.creature.squad.members] },
    },
  ]);
}
