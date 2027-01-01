import { applyCommand, type HexEngineState } from '../commands/apply-command';
import type { DomainEvent } from '../commands/types';
import type { HeroState } from '../hero-movement/hero-state';
import { isEnterableTile } from '../hero-movement/move-planner';
import type { InventoryState } from '../inventory/inventory-state';
import {
  executeProgressCommand,
  serverKnowledgeContext,
  type ProgressOutcome,
} from '../aggregates/execute-progress-command';
import type { KnowledgeCommand } from '../knowledge/commands';
import type { Presence, ProgressState } from '../aggregates/progress-state';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { fogRevealedSince } from './fog-events';
import { explorerOf } from './game-boards';
import { MapRegistry } from '../registry/world-map-registry';
import { hexDistance } from '../utils/hex-utils';
import type { WorldEffect } from './server-ports';
import { worldDropContext, type ServerWorld } from './server-world';
import { heroCellOf, moveHero } from './hero-presence';
import { presenceOn } from './board-arrival';
import { isPlayer, playerActor, type Actor, type ActorCommand } from '../actors/actor-command';

export interface WorldRun {
  world: ServerWorld;
  progress: ProgressState;
  inventory: InventoryState;
  heroId: string;
  now: number;
}

export type WorldOutcome =
  | {
      ok: true;
      world: ServerWorld;
      progress: ProgressState;
      inventory: InventoryState;
      events: DomainEvent[];
      effects: WorldEffect[];
    }
  | {
      ok: false;
      code: string;
      events: DomainEvent[];
      effects: WorldEffect[];
    };

export function heroOf(run: WorldRun): HeroState | null {
  return heroAt(run, heroCellOf(run.world));
}

export function heroAt(run: WorldRun, heroCoordinates: IHexCoordinates | null): HeroState | null {
  if (!heroCoordinates) return null;
  return {
    id: run.heroId,
    controlledBy: null,
    coordinates: { ...heroCoordinates },
    heroSteps: run.progress.steps,
  };
}

export function refuse(
  code: string,
  events: DomainEvent[] = [],
  effects: WorldEffect[] = [],
): WorldOutcome {
  return { ok: false, code, events, effects };
}

export function locationOf(world: ServerWorld) {
  return {
    locationKey: world.locationKey,
    mapId: world.map.id,
    boardKind: MapRegistry.get(world.locationKey).boardKind,
  };
}

export function stateOf(run: WorldRun, hero: HeroState): HexEngineState {
  return {
    map: run.world.map,
    heroes: { [run.heroId]: hero },
    knowledge: run.progress.knowledge,
    knowledgeContext: serverKnowledgeContext(presenceAt(run.world, hero)),
    location: locationOf(run.world),
    inventory: run.inventory,
    inventoryContext: { stashOpen: false, battleOpen: false },
    engagement: run.world.engagement ?? undefined,
    tokenSource: {
      seed: run.world.worldSeed,
      sourceId: run.world.map.id,
      dropContext: worldDropContext(run.world),
    },
  };
}

export function presenceAt(world: ServerWorld, hero: HeroState): Presence {
  return {
    locationKey: world.locationKey,
    mapId: world.map.id,
    coordinates: { ...hero.coordinates },
  };
}

export function stepRefusal(
  world: ServerWorld,
  hero: HeroState,
  target: IHexCoordinates,
): 'INVALID_STEP' | 'BLOCKED' | null {
  if (hexDistance(hero.coordinates, target) !== 1) return 'INVALID_STEP';
  return isEnterableTile(world.map, target) ? null : 'BLOCKED';
}

type HexMove =
  | { ok: true; engagement: ServerWorld['engagement']; events: DomainEvent[] }
  | { ok: false; code: string; events: DomainEvent[] };

function moveOneHex(run: WorldRun, hero: HeroState, target: IHexCoordinates): HexMove {
  const planning: HexEngineState = {
    map: run.world.map,
    heroes: { [run.heroId]: { ...hero, coordinates: { ...hero.coordinates } } },
    location: locationOf(run.world),
    engagement: run.world.engagement ?? undefined,
  };
  const { events } = applyCommand(
    planning,
    { type: 'MOVE_HERO', payload: { heroId: run.heroId, target } },
    { worldMap: { combatActive: false } },
  );
  if (!events.some((event) => event.type === 'HERO_MOVED'))
    return { ok: false, code: 'UNREACHABLE', events };
  return { ok: true, engagement: planning.engagement ?? run.world.engagement, events };
}

function arriveAt(
  run: WorldRun,
  target: IHexCoordinates,
  move: Extract<HexMove, { ok: true }>,
  paid: { progress: ProgressState; events: DomainEvent[] },
): WorldOutcome {
  const world: ServerWorld = { ...run.world, engagement: move.engagement };
  const { revealCount } = explorerOf(world.map);
  moveHero(world, { id: run.heroId, sight: run.inventory }, target);
  const progress = paid.progress.presence
    ? { ...paid.progress, presence: presenceOn(world) }
    : paid.progress;
  const fog = fogRevealedSince(world, revealCount);
  return {
    ok: true,
    world,
    progress,
    inventory: run.inventory,
    events: [...move.events, ...paid.events, ...fog],
    effects: [],
  };
}

export function worldBattleOpen(world: ServerWorld): boolean {
  return world.engagement?.ambush === true;
}

export type WorldAction = { kind: 'step'; target: IHexCoordinates };

export function worldTurnRefusal(
  run: WorldRun,
  actor: Actor,
): 'BATTLE_OPEN' | 'NOT_YOUR_TURN' | null {
  if (worldBattleOpen(run.world)) return 'BATTLE_OPEN';
  return isPlayer(actor, run.heroId) ? null : 'NOT_YOUR_TURN';
}

export function actInWorld(run: WorldRun, command: ActorCommand<WorldAction>): WorldOutcome {
  const refused = worldTurnRefusal(run, command.actor);
  if (refused) return refuse(refused);
  return stepPlayer(run, command.action.target);
}

export function stepWorld(run: WorldRun, target: IHexCoordinates): WorldOutcome {
  return actInWorld(run, { actor: playerActor(run.heroId), action: { kind: 'step', target } });
}

function stepPlayer(run: WorldRun, target: IHexCoordinates): WorldOutcome {
  const { heroId, progress } = run;
  const { revision } = progress.knowledge;
  const action = { kind: 'step' as const, target };
  return stepByKnowledgeCommand(run, { type: 'KNOWLEDGE', payload: { heroId, revision, action } });
}

export function stepByKnowledgeCommand(run: WorldRun, command: KnowledgeCommand): WorldOutcome {
  const { action } = command.payload;
  if (action.kind !== 'step' || !action.target) return refuse('INVALID_STEP');
  const hero = heroOf(run);
  if (!hero) return refuse('NO_POSITION');
  return stepWithPayment(run, hero, action.target, (progress) =>
    executeProgressCommand(progress, command, false, run.inventory),
  );
}

export function stepWithPayment(
  run: WorldRun,
  hero: HeroState,
  target: IHexCoordinates,
  pay: (progress: ProgressState) => ProgressOutcome | null,
): WorldOutcome {
  if (worldBattleOpen(run.world)) return refuse('BATTLE_OPEN');
  const blocked = stepRefusal(run.world, hero, target);
  if (blocked) return refuse(blocked);
  const move = moveOneHex(run, hero, target);
  if (!move.ok) return refuse(move.code, move.events);

  const progress = structuredClone(run.progress);
  progress.presence = presenceAt(run.world, hero);
  const paid = pay(progress);
  if (!paid || !paid.ok)
    return refuse(paid && !paid.ok ? paid.code : 'REJECTED', paid?.events ?? []);
  return arriveAt(run, target, move, paid);
}
