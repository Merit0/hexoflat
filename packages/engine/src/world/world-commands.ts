import { stepDelveEntryPuzzle } from './delve-entry-puzzle';
import { applyCommand, type HexEngineState } from '../commands/apply-command';
import type { StartHexActionCommand } from '../commands/hex-engine-commands';
import type { DomainEvent } from '../commands/types';
import type { HeroState } from '../hero-movement/hero-state';
import { isEnterableTile } from '../hero-movement/move-planner';
import type { InventoryState } from '../inventory/inventory-state';
import { applyToolWear } from '../inventory/apply-inventory';
import type { THeroToolKey } from '../content/equipment.content';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { carriedDelveKey, consumeDelveKey } from '../delves/delve-keys';
import { openDelveAt } from '../delves/delve-record';
import { applyEffectsCommand } from '../effects/apply-effects';
import { EHexActionType } from '../enums/hex-action-type';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import {
  executeProgressCommand,
  serverKnowledgeContext,
} from '../aggregates/execute-progress-command';
import type { PlayerCommand } from '../aggregates/player-commands';
import type { Presence, ProgressState } from '../aggregates/progress-state';
import { HERO_BASE_HEALTH, HeroModel } from '../models/hero-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { fogRevealedSince, hiddenCellsOf, revealForHero } from './hero-sight-reveal';
import { isChestOpening } from '../chests/open-chest';
import { MapRegistry } from '../registry/world-map-registry';
import { hexDistance } from '../utils/hex-utils';
import { createRecordingPorts, type WorldClientHint, type WorldEffect } from './server-ports';
import { worldDropContext, type ServerWorld } from './server-world';
import { diffTiles, snapshotTiles, type TileDiff, type TileSnapshot } from './tile-diff';
import { tokenOn } from './token-commands';
import { heroCellOf, stepHero } from './hero-presence';
import { presenceOn } from './board-arrival';
import { isPlayer, playerActor, type Actor, type ActorCommand } from '../actors/actor-command';
import { assertNever } from '../utils/assert-never';

export interface WorldRun {
  world: ServerWorld;
  progress: ProgressState;
  inventory: InventoryState;
  heroId: string;
  now: number;
  client?: WorldClientHint;
}

export type WorldOutcome =
  | {
      ok: true;
      world: ServerWorld;
      progress: ProgressState;
      inventory: InventoryState;
      events: DomainEvent[];
      tileDiffs: TileDiff[];
      effects: WorldEffect[];
      touched?: ServerWorld[];
    }
  | {
      ok: false;
      code: string;
      events: DomainEvent[];
      effects: WorldEffect[];
      inventory?: InventoryState;
    };

export function heroModelOf(progress: ProgressState): HeroModel {
  return new HeroModel().setMaxHealth(HERO_BASE_HEALTH).restoreHealth(progress.health);
}

export function heroOf(run: WorldRun): HeroState | null {
  return heroAt(run, heroCellOf(run.world, run.heroId));
}

export function heroAt(run: WorldRun, heroCoordinates: IHexCoordinates | null): HeroState | null {
  if (!heroCoordinates) return null;
  return {
    id: run.heroId,
    controlledBy: null,
    coordinates: { ...heroCoordinates },
    heroSteps: run.progress.steps,
    portal: run.progress.portal,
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
    mapId: world.mapId,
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
    placementScope: MapRegistry.get(run.world.locationKey).recipe,
    inventory: run.inventory,
    inventoryContext: { stashOpen: false, battleOpen: false },
    engagement: run.world.engagement ?? undefined,
    loot: {
      seed: run.world.worldSeed,
      sourceId: run.world.mapId,
      dropContext: worldDropContext(run.world),
    },
  };
}

export function tickWorld(run: WorldRun): WorldOutcome {
  const hero = heroOf(run);
  if (!hero) return refuse('NO_POSITION');
  const world: ServerWorld = { ...run.world, map: run.world.map };
  const progress = structuredClone(run.progress);
  const before = snapshotTiles(world.map);
  const state = stateOf({ ...run, world, progress }, hero);
  const model = heroModelOf(progress);
  const { ctx, effects } = createRecordingPorts(run.client, model);
  const { events } = applyCommand(state, { type: 'WORLD_TICK', payload: { now: run.now } }, ctx);
  progress.health = model.healthState();
  return {
    ok: true,
    world,
    progress,
    inventory: state.inventory ?? run.inventory,
    events,
    tileDiffs: diffTiles(before, world.map),
    effects,
  };
}

export function presenceAt(world: ServerWorld, hero: HeroState): Presence {
  return {
    locationKey: world.locationKey,
    mapId: world.mapId,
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

export type HexMove =
  | { ok: true; before: TileSnapshot; engagement: ServerWorld['engagement']; events: DomainEvent[] }
  | { ok: false; code: string; events: DomainEvent[] };

export function moveOneHex(run: WorldRun, hero: HeroState, target: IHexCoordinates): HexMove {
  const before = snapshotTiles(run.world.map);
  const planning: HexEngineState = {
    map: run.world.map,
    heroes: { [run.heroId]: { ...hero, coordinates: { ...hero.coordinates } } },
    location: locationOf(run.world),
    engagement: run.world.engagement ?? undefined,
  };
  const { events } = applyCommand(
    planning,
    { type: 'MOVE_HERO', payload: { heroId: run.heroId, target } },
    createRecordingPorts().ctx,
  );
  if (!events.some((event) => event.type === 'HERO_MOVED'))
    return { ok: false, code: 'UNREACHABLE', events };
  return { ok: true, before, engagement: planning.engagement ?? run.world.engagement, events };
}

export function arriveAt(
  run: WorldRun,
  target: IHexCoordinates,
  move: Extract<HexMove, { ok: true }>,
  paid: { progress: ProgressState; events: DomainEvent[] },
): WorldOutcome {
  const from = heroCellOf(run.world, run.heroId)!;
  const world: ServerWorld = { ...run.world, engagement: move.engagement };
  stepHero(world, run.heroId, target);
  const progress = paid.progress.presence
    ? { ...paid.progress, presence: presenceOn(world) }
    : paid.progress;
  const fog = revealForHero(world, target, run.inventory, 'step');
  const puzzleEvents = stepDelveEntryPuzzle(
    world,
    openDelveAt(run.progress.delves, world.mapId),
    from,
    target,
  );
  return {
    ok: true,
    world,
    progress,
    inventory: run.inventory,
    events: [...move.events, ...paid.events, ...fog, ...puzzleEvents],
    tileDiffs: diffTiles(move.before, world.map),
    effects: [],
  };
}

export function worldBattleOpen(world: ServerWorld): boolean {
  return !!world.battle || world.engagement?.ambush === true;
}

export type WorldAction =
  | { kind: 'step'; target: IHexCoordinates }
  | { kind: 'act'; command: StartHexActionCommand['payload']; travelling: boolean };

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
  const { action } = command;
  switch (action.kind) {
    case 'step':
      return stepPlayer(run, action.target);
    case 'act':
      return actPlayer(run, action.command, action.travelling);
    default:
      return assertNever(action);
  }
}

export function stepWorld(run: WorldRun, target: IHexCoordinates): WorldOutcome {
  return actInWorld(run, { actor: playerActor(run.heroId), action: { kind: 'step', target } });
}

export function actWorld(
  run: WorldRun,
  command: StartHexActionCommand['payload'],
  travelling = false,
): WorldOutcome {
  return actInWorld(run, {
    actor: playerActor(run.heroId),
    action: { kind: 'act', command, travelling },
  });
}

function stepPlayer(run: WorldRun, target: IHexCoordinates): WorldOutcome {
  const hero = heroOf(run);
  if (!hero) return refuse('NO_POSITION');
  const blocked = stepRefusal(run.world, hero, target);
  if (blocked) return refuse(blocked);
  const move = moveOneHex(run, hero, target);
  if (!move.ok) return refuse(move.code, move.events);

  const progress = structuredClone(run.progress);
  progress.presence = presenceAt(run.world, hero);
  const stepCommand = {
    type: 'KNOWLEDGE',
    payload: {
      heroId: run.heroId,
      revision: progress.knowledge.revision,
      action: { kind: 'step', target },
    },
  } as PlayerCommand;
  const paid = executeProgressCommand(progress, stepCommand, false, run.inventory);
  if (!paid || !paid.ok)
    return refuse(paid && !paid.ok ? paid.code : 'REJECTED', paid?.events ?? []);
  return arriveAt(run, target, move, paid);
}

function actPlayer(
  run: WorldRun,
  command: StartHexActionCommand['payload'],
  travelling: boolean,
): WorldOutcome {
  const hero = heroOf(run);
  if (!hero) return refuse('NO_POSITION');
  if (hexDistance(hero.coordinates, command.coordinates) > 1) return refuse('TOO_FAR');
  const hands = (['weapon', 'shield'] as const)
    .flatMap((slot) => {
      const item = run.inventory.equip[slot];
      return item && (item.type !== EHexobjectGroup.TOOL || item.token) ? [{ slot, item }] : [];
    })
    .sort((a, b) => a.item.id.localeCompare(b.item.id, 'en'));
  const matching = hands.filter(({ item }) => item.key === command.toolKey);
  const held = matching.find(({ item }) => item.token?.durability !== 0) ?? matching[0];
  const active = run.client?.tool.active;
  const missing =
    (command.toolKey !== HEXOBJECT_KEYS.HAND && !held) ||
    (active && active !== HEXOBJECT_KEYS.HAND && !hands.some(({ item }) => item.key === active));
  if (missing) return refuse('ACTION_REJECTED');
  if (held?.item.token?.durability === 0) {
    const { coordinates, actionType } = command;
    return refuse('ACTION_REJECTED', [
      {
        type: 'HEX_ACTION_START_REJECTED',
        payload: { coordinates, actionType, message: 'Tool is broken!' },
      },
    ]);
  }
  const descentTile =
    command.actionType === EHexActionType.ENTER
      ? run.world.map.tiles.find((tile) => hexDistance(tile.coordinates, command.coordinates) === 0)
      : undefined;
  const descent = descentTile ? tokenOn(run.world.map, descentTile) : null;
  const locked =
    descent?.hexobjectKey === HEXOBJECT_KEYS.DELVE_DESCENT &&
    descent.groupType === EHexobjectGroup.CONSTRUCTION &&
    descent.construction.isLocked;
  const key = locked && travelling ? carriedDelveKey(run.inventory, run.world.mapId) : undefined;
  if (locked && !key) return refuse('DELVE_KEY_REQUIRED');

  const from = { ...hero.coordinates };
  const world: ServerWorld = { ...run.world, map: run.world.map };
  const progress = structuredClone(run.progress);
  const inventory = structuredClone(run.inventory);
  const before = snapshotTiles(world.map);
  const target = world.map.tiles.find(
    (tile) => hexDistance(tile.coordinates, command.coordinates) === 0,
  );
  const chestFog =
    target && isChestOpening(world.map, target, command.actionType)
      ? hiddenCellsOf(world.map)
      : null;
  const state = stateOf({ ...run, world, progress, inventory }, hero);
  const model = heroModelOf(progress);
  const wear: { inventory?: InventoryState; events: DomainEvent[] } = { events: [] };
  const toolKey = held?.item.key ?? HEXOBJECT_KEYS.HAND;
  const { ctx, effects } = createRecordingPorts(run.client, model, {
    key: toolKey as THeroToolKey,
    itemId: held?.item.id,
    wear: (pct) => {
      if (!held) return true;
      const result = applyToolWear(inventory, held.slot, pct);
      if (result.inventory !== inventory) wear.inventory = result.inventory;
      wear.events.push(...result.events);
      return result.usable;
    },
  });
  const { events } = applyCommand(
    state,
    {
      type: 'START_HEX_ACTION',
      payload: { ...command, heroId: run.heroId, now: run.now, toolKey },
    },
    ctx,
  );
  events.push(...wear.events);
  if (events.some((event) => event.type === 'HEX_ACTION_START_REJECTED')) {
    return {
      ok: false,
      code: 'ACTION_REJECTED',
      events,
      effects,
      ...(wear.inventory ? { inventory: wear.inventory } : {}),
    };
  }
  if (chestFog) events.push(...fogRevealedSince(world, chestFog, 'chest'));
  if (key) {
    const unlocked = applyEffectsCommand(state, {
      type: 'APPLY_EFFECTS',
      payload: { effects: [{ effectId: 'unlock', target: command.coordinates }] },
    });
    events.push(...unlocked.events);
    state.inventory = consumeDelveKey(state.inventory ?? inventory, key, events);
  }
  world.engagement = state.engagement ?? world.engagement;
  const stands = hero.coordinates;
  if (hexDistance(stands, from) > 0) {
    stepHero(world, run.heroId, stands);
    if (progress.presence) progress.presence = presenceOn(world);
  }
  progress.health = model.healthState();
  return {
    ok: true,
    world,
    progress,
    inventory: wear.inventory ?? state.inventory ?? inventory,
    events,
    tileDiffs: diffTiles(before, world.map),
    effects,
  };
}
