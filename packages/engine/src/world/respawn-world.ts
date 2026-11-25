import { heroFogRadius } from '../map/hero-fog';
import { revealAroundHero, revealEntryTile } from '../map/fog-service';
import type { DelveCloseReason } from '../delves/delve-record';
import { closePortalIfOpen } from '../portal/apply-portal';
import type { ServerWorld } from './server-world';
import { removeClosedPortals } from './world-leave';
import { heroOf } from './world-commands';
import { closeDelveAt } from './delve-world';
import type { TravelOutcome, TravelRun } from './travel-types';

const RESPAWN_LOCATION = 'camping';
const RESPAWN_HEARTS = 1;

export type RespawnReason = Extract<DelveCloseReason, 'DEATH' | 'EXHAUSTED'>;

export function respawnWorld(run: TravelRun, reason: RespawnReason = 'DEATH'): TravelOutcome {
  const { world: departed } = run;
  const progress = structuredClone(run.progress);
  const hero = heroOf({ ...run, progress });
  if (!hero) return { ok: false, code: 'NO_POSITION', events: [], effects: [] };

  const closure = closePortalIfOpen(
    { map: departed.map, heroes: { [run.heroId]: hero } },
    run.heroId,
    { kind: 'DEATH' },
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
    ...closeDelveAt(progress, departed.mapId, run.now, reason),
    {
      type: 'HERO_RESPAWNED',
      payload: { heroId: run.heroId, from: departed.locationKey, to: RESPAWN_LOCATION },
    },
  ];
  return {
    ok: true,
    departed,
    destination,
    replaced: null,
    touched,
    progress,
    inventory: run.inventory,
    events,
    effects: [],
  };
}
