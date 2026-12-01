import { heroFogRadius } from '../map/hero-fog';
import { revealAroundHero, revealEntryTile } from '../map/fog-service';
import type { ProgressState } from '../aggregates/progress-state';
import type { DomainEvent } from '../commands/types';
import { freeDelve, openDelveAt, releasedLevels } from '../delves/delve-record';
import { discardClosedDelveKeys } from '../delves/delve-keys';
import type { InventoryState } from '../inventory/inventory-state';
import { closePortalIfOpen } from '../portal/apply-portal';
import type { ServerWorld } from './server-world';
import { removeClosedPortals } from './world-leave';
import { heroOf } from './world-commands';
import { closeDelveAt, removedWorlds } from './delve-world';
import type { TravelOutcome, TravelRun } from './travel-types';
import { withLegacyBossVictory } from './delve-boss';
import { CAMP_LOCATION } from '../registry/location-key';

export const RESPAWN_LOCATION = CAMP_LOCATION;
const RESPAWN_HEARTS = 1;

export function respawnWorld(run: TravelRun): TravelOutcome {
  return leaveBattleForCamp(run, 'DEATH');
}

export function leaveBattleForCamp(run: TravelRun, reason: 'DEATH' | 'FLEE'): TravelOutcome {
  const { world: departed } = run;
  const progress = withLegacyBossVictory(structuredClone(run.progress), run);
  const hero = heroOf({ ...run, progress });
  if (!hero) return { ok: false, code: 'NO_POSITION', events: [], effects: [] };

  const closure = closePortalIfOpen(
    { map: departed.map, heroes: { [run.heroId]: hero } },
    run.heroId,
    { kind: reason },
  );
  progress.portal = hero.portal ?? null;
  departed.battle = null;
  departed.engagement = null;

  const inCamp = departed.locationKey === RESPAWN_LOCATION;
  const destination: ServerWorld = inCamp
    ? departed
    : (run.loadStored(RESPAWN_LOCATION) ?? run.create(RESPAWN_LOCATION));
  const touched = removeClosedPortals(closure, [departed, destination], run);

  destination.heroCoordinates = destination.heroCoordinates ?? { columnIndex: 0, rowIndex: 0 };
  revealAroundHero(destination.map, destination.heroCoordinates, heroFogRadius(run.inventory));
  revealEntryTile(destination.map);

  if (reason === 'DEATH') progress.health.current = RESPAWN_HEARTS;
  progress.presence = {
    locationKey: RESPAWN_LOCATION,
    mapId: destination.mapId,
    coordinates: { ...destination.heroCoordinates },
  };
  const events = [
    ...closure,
    ...closeDelveAt(
      progress,
      departed.mapId,
      run.now,
      reason === 'FLEE' && openDelveAt(progress.delves, departed.mapId)?.bossDefeated
        ? 'BOSS'
        : reason,
    ),
    reason === 'DEATH'
      ? {
          type: 'HERO_RESPAWNED',
          payload: { heroId: run.heroId, from: departed.locationKey, to: RESPAWN_LOCATION },
        }
      : {
          type: 'WORLD_TRAVELLED',
          payload: {
            heroId: run.heroId,
            from: departed.locationKey,
            to: RESPAWN_LOCATION,
            via: 'portal',
          },
        },
  ];
  const removed = removedWorlds(departed, progress.delves, events);
  return {
    ok: true,
    departed,
    destination,
    removed,
    touched,
    progress,
    inventory: discardClosedDelveKeys(run.inventory, removed, events),
    events,
    effects: [],
  };
}

export function leaveLostLevel(
  progress: ProgressState,
  camp: ServerWorld,
  inventory: InventoryState,
): {
  progress: ProgressState;
  inventory: InventoryState;
  events: DomainEvent[];
  removed: string[];
} {
  const lost = progress.presence?.mapId ?? '';
  const record = openDelveAt(progress.delves, lost);
  const { heroId } = progress.knowledge;
  const freed =
    progress.delves && record
      ? freeDelve(progress.delves, record, { heroId, reason: 'LEVEL_LOST' })
      : { delves: progress.delves, events: [] };
  const coordinates = { ...(camp.heroCoordinates ?? { columnIndex: 0, rowIndex: 0 }) };
  const removed = releasedLevels(freed.events);
  return {
    progress: {
      ...progress,
      ...(freed.delves ? { delves: freed.delves } : {}),
      portal: progress.portal?.originMapId === lost ? null : progress.portal,
      presence: { locationKey: RESPAWN_LOCATION, mapId: camp.mapId, coordinates },
    },
    inventory: discardClosedDelveKeys(inventory, [...removed, lost], freed.events),
    events: freed.events,
    removed,
  };
}
