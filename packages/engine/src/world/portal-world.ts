import { secretPathFailed } from '../delves/secret-path';
import { heroFogRadius } from '../map/hero-fog';
import { applyCommand, type HexEngineState } from '../commands/apply-command';
import type { DomainEvent } from '../commands/types';
import { closePortalIfOpen } from '../portal/apply-portal';
import { findPortalSpot, placeReturnPortal } from '../portal/portal-placement';
import type { PortalLink } from '../portal/portal-state';
import { revealAroundHero, revealEntryTile } from '../map/fog-service';
import { findFreeHexNear } from '../map/free-hex-finder';
import { CAMP_PORTAL_SPOT } from '../content/boards/camp-portal-spot';
import { openDelveAt, releasedLevels } from '../delves/delve-record';
import { discardClosedDelveKeys } from '../delves/delve-keys';
import { closeDelveAt } from './delve-world';
import { withLegacyBossVictory } from './delve-boss';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import {
  CAMP_LOCATION,
  isCampLocation,
  isDelveLocation,
  isSurfaceLocation,
  type LocationKey,
} from '../registry/location-key';
import { createRecordingPorts } from './server-ports';
import type { ServerWorld } from './server-world';
import { diffTiles, snapshotTiles } from './tile-diff';
import type { TravelOutcome } from './travel-types';
import { removeClosedPortals, type WorldFinders } from './world-leave';
import {
  heroOf,
  locationOf,
  refuse,
  stateOf,
  worldBattleOpen,
  type WorldOutcome,
  type WorldRun,
} from './world-commands';

export interface PortalRun extends WorldRun, WorldFinders {}

function reasonOf(events: DomainEvent[], type: string): string {
  const rejected = events.find((event) => event.type === type);
  return (rejected?.payload as { reason?: string } | undefined)?.reason ?? 'REJECTED';
}

export function openPortalWorld(run: WorldRun, target: IHexCoordinates): WorldOutcome {
  if (worldBattleOpen(run.world)) return refuse('BATTLE_OPEN');
  const hero = heroOf(run);
  if (!hero) return refuse('NO_POSITION');
  const world: ServerWorld = { ...run.world };
  const progress = structuredClone(run.progress);
  const inventory = structuredClone(run.inventory);
  const before = snapshotTiles(world.map);
  const state = stateOf({ ...run, world, progress, inventory }, hero);
  const { ctx, effects } = createRecordingPorts(run.client);
  const { events } = applyCommand(
    state,
    { type: 'OPEN_PORTAL', payload: { heroId: run.heroId, target } },
    ctx,
  );
  if (!events.some((event) => event.type === 'PORTAL_OPENED')) {
    return refuse(reasonOf(events, 'PORTAL_OPEN_REJECTED'), events, effects);
  }
  progress.portal = hero.portal ?? null;
  return {
    ok: true,
    world,
    progress,
    inventory: state.inventory ?? inventory,
    events,
    tileDiffs: diffTiles(before, world.map),
    effects,
  };
}

export function enterPortalWorld(run: PortalRun): TravelOutcome {
  const { world } = run;
  const progress = withLegacyBossVictory(structuredClone(run.progress), run);
  const hero = heroOf({ ...run, progress });
  if (!hero) return { ok: false, code: 'NO_POSITION', events: [], effects: [] };
  if (worldBattleOpen(world)) return { ok: false, code: 'BATTLE_OPEN', events: [], effects: [] };
  const state: HexEngineState = {
    map: world.map,
    heroes: { [run.heroId]: hero },
    location: locationOf(world),
  };
  const { events } = applyCommand(
    state,
    { type: 'ENTER_PORTAL', payload: { heroId: run.heroId } },
    createRecordingPorts().ctx,
  );
  const entered = events.find((event) => event.type === 'PORTAL_ENTERED');
  if (!entered) {
    return { ok: false, code: reasonOf(events, 'PORTAL_ENTER_REJECTED'), events, effects: [] };
  }
  const { to, toMapId, arrivalNear } = entered.payload as {
    to: LocationKey;
    toMapId: string | null;
    arrivalNear: IHexCoordinates | null;
  };
  const destination =
    (isCampLocation(to) ? run.loadStored(CAMP_LOCATION) : toMapId ? run.loadById(toMapId) : null) ??
    (isSurfaceLocation(to) ? run.create(to) : null);
  if (!destination) return { ok: false, code: 'NO_PORTAL', events: [], effects: [] };
  const delve = openDelveAt(progress.delves, world.mapId);
  const endReason = delve?.bossDefeated
    ? 'BOSS'
    : secretPathFailed(world.entryPuzzle)
      ? 'PUZZLE_LOST'
      : null;
  if (!isDelveLocation(to) && delve && endReason) {
    events.push(
      ...closeDelveAt(progress, world.mapId, run.now, endReason),
      ...closePortalIfOpen(state, run.heroId, { kind: 'GATE' }),
    );
  }
  const closed = events.some((event) => event.type === 'PORTAL_CLOSED');
  const link: PortalLink | null = hero.portal ?? null;
  let anchor = arrivalNear;
  const leavingDelve = isDelveLocation(world.locationKey);
  if (!closed && link && (link.campHex || leavingDelve)) {
    const spot = findPortalSpot(
      destination.map,
      link.campHex ?? CAMP_PORTAL_SPOT,
      destination.heroCoordinates ? [destination.heroCoordinates] : [],
    );
    if (leavingDelve && (!spot || !findFreeHexNear(destination.map, spot))) {
      return { ok: false, code: 'NO_PORTAL_SPOT', events: [], effects: [] };
    }
    if (spot && placeReturnPortal(destination.map, spot)) {
      anchor = spot;
      hero.portal = { ...link, campHex: spot };
    }
  }
  const stand = !isDelveLocation(to) && anchor ? findFreeHexNear(destination.map, anchor) : null;
  destination.heroCoordinates = stand ??
    destination.heroCoordinates ?? { columnIndex: 0, rowIndex: 0 };
  revealAroundHero(destination.map, destination.heroCoordinates, heroFogRadius(run.inventory));
  revealEntryTile(destination.map);
  const touched = removeClosedPortals(events, [world, destination], run);
  progress.portal = hero.portal ?? null;
  progress.presence = {
    locationKey: to,
    mapId: destination.mapId,
    coordinates: { ...destination.heroCoordinates },
  };
  events.push({
    type: 'WORLD_TRAVELLED',
    payload: { heroId: run.heroId, from: world.locationKey, to, via: 'portal' },
  });
  const removed = releasedLevels(events);
  return {
    ok: true,
    departed: world,
    destination,
    removed,
    touched,
    progress,
    inventory: discardClosedDelveKeys(run.inventory, removed, events),
    events,
    effects: [],
  };
}

export function closePortalWorld(
  run: WorldRun & Pick<WorldFinders, 'loadStored' | 'loadById'>,
): WorldOutcome {
  const progress = structuredClone(run.progress);
  const hero = heroOf({ ...run, progress });
  if (!hero) return refuse('NO_POSITION');
  const world: ServerWorld = { ...run.world };
  const before = snapshotTiles(world.map);
  const events = closePortalIfOpen({ map: world.map, heroes: { [run.heroId]: hero } }, run.heroId, {
    kind: 'DEATH',
  });
  if (events.length === 0) return refuse('NO_PORTAL');
  const touched = removeClosedPortals(events, [world], run);
  progress.portal = null;
  return {
    ok: true,
    world,
    progress,
    inventory: run.inventory,
    events,
    tileDiffs: diffTiles(before, world.map),
    effects: [],
    touched,
  };
}
