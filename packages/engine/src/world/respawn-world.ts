import { revealForHero } from './hero-sight-reveal';
import { presenceOn, requireArrival } from './board-arrival';
import { carryHero, heroCellOf, returnHexOf } from './hero-presence';
import type { ProgressState } from '../aggregates/progress-state';
import type { DomainEvent } from '../commands/types';
import { freeDelve, openDelveAt, releasedLevels } from '../delves/delve-record';
import { boardOwnerOf } from './board-owner';
import { boardAt, closedVisitBoards, heroJourneyOf, homeOf, journeyOf } from './journey';
import { discardClosedDelveKeys } from '../delves/delve-keys';
import type { InventoryState } from '../inventory/inventory-state';
import { closePortalIfOpen } from '../portal/apply-portal';
import type { ServerWorld } from './server-world';
import { removeClosedPortals } from './world-leave';
import { heroAt } from './world-commands';
import { liftBattleTokens } from './battle-board-tokens';
import { closeDelveAt } from './delve-world';
import type { TravelOutcome, TravelRun } from './travel-types';

const RESPAWN_HEARTS = 1;

export function respawnWorld(run: TravelRun): TravelOutcome {
  return leaveBattleForCamp(run, 'DEATH');
}

export function leaveBattleForCamp(run: TravelRun, reason: 'DEATH' | 'FLEE'): TravelOutcome {
  const { world: departed } = run;
  const progress = structuredClone(run.progress);
  const hero = heroAt(
    { ...run, progress },
    heroCellOf(departed, run.heroId) ?? returnHexOf(departed),
  );
  if (!hero) return { ok: false, code: 'NO_POSITION', events: [], effects: [] };

  const closure = closePortalIfOpen(
    { map: departed.map, heroes: { [run.heroId]: hero } },
    run.heroId,
    { kind: reason },
  );
  progress.portal = hero.portal ?? null;
  const home = homeOf(heroJourneyOf(progress, departed));
  const destination = departed.locationKey === home.board ? departed : boardAt(run, home);
  if (!destination) return { ok: false, code: 'NO_WORLD', events: [], effects: [] };
  const touched = removeClosedPortals(closure, [departed, destination], run);

  const arrival = requireArrival(
    destination === departed
      ? (heroCellOf(departed, run.heroId) ?? returnHexOf(departed))
      : returnHexOf(destination),
    'RESPAWN',
    destination,
  );
  if (departed.battle) {
    liftBattleTokens(departed, departed.battle, run.heroId, destination, arrival);
    departed.battle = null;
  }
  departed.engagement = null;
  carryHero(departed, destination, run.heroId, arrival);
  const fog = revealForHero(destination, arrival, run.inventory, 'respawn');

  if (reason === 'DEATH') progress.health.current = RESPAWN_HEARTS;
  progress.presence = { ...presenceOn(destination), locationKey: home.board };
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
          payload: { heroId: run.heroId, from: departed.locationKey, to: home.board },
        }
      : {
          type: 'WORLD_TRAVELLED',
          payload: {
            heroId: run.heroId,
            from: departed.locationKey,
            to: home.board,
            via: 'portal',
          },
        },
    ...fog,
  ];
  const removed = closedVisitBoards(releasedLevels(events), departed, progress);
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
  const { presence } = progress;
  const lost = presence?.mapId ?? '';
  const record = openDelveAt(progress.delves, lost);
  const { heroId } = progress.knowledge;
  const freed =
    progress.delves && record
      ? freeDelve(progress.delves, record, { heroId, reason: 'LEVEL_LOST' })
      : { delves: progress.delves, events: [] };
  const home = homeOf(journeyOf(progress));
  const coordinates = { ...requireArrival(camp.heroCoordinates, 'LOST_LEVEL', camp) };
  carryHero(camp, camp, heroId, coordinates);
  const after: ProgressState = {
    ...progress,
    ...(freed.delves ? { delves: freed.delves } : {}),
    portal: progress.portal?.originMapId === lost ? null : progress.portal,
    presence: { locationKey: home.board, mapId: camp.mapId, coordinates },
  };
  const departed = presence
    ? { mapId: lost, owner: boardOwnerOf(null, presence.locationKey) }
    : null;
  const removed = closedVisitBoards(releasedLevels(freed.events), departed, after);
  return {
    progress: after,
    inventory: discardClosedDelveKeys(inventory, removed, freed.events),
    events: freed.events,
    removed,
  };
}
