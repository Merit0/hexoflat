import type { DomainEvent } from '../commands/types';
import { isDelveLocation } from '../registry/location-key';
import { discardClosedDelveKeys } from '../delves/delve-keys';
import { openDelveLevels } from '../delves/delve-record';
import { closeEvent } from '../portal/apply-portal';
import { heroSummaries, spendBattleConsumables } from '../squads/squad-battle';
import type { TravelOutcome, TravelRun } from './travel-types';
import { removeClosedPortals } from './world-leave';
import { boardAt, closedVisitBoards, homeOf, journeyOf } from './journey';

export function resetDelvesWorld(run: TravelRun): TravelOutcome {
  const { world: departed, heroId } = run;
  const progress = structuredClone(run.progress);
  const inDelve = isDelveLocation(departed.locationKey);
  const destination = inDelve ? boardAt(run, homeOf(journeyOf(progress))) : departed;
  if (!destination?.heroCoordinates)
    return { ok: false, code: 'NO_POSITION', effects: [], events: [] };

  const released = Object.values(openDelveLevels(progress.delves)).flat();
  if (progress.delves) progress.delves.records = {};
  progress.presence = {
    locationKey: destination.locationKey,
    mapId: destination.mapId,
    coordinates: { ...destination.heroCoordinates },
  };
  const events: DomainEvent[] = [{ type: 'DELVES_RESET', payload: { heroId } }];
  if (progress.portal && isDelveLocation(progress.portal.originLocationKey)) {
    events.push(closeEvent(heroId, 'OTHER_GATE', progress.portal));
    progress.portal = null;
  }
  const removed = closedVisitBoards(released, departed, progress);
  if (progress.effort?.open && removed.includes(progress.effort.open.mapId))
    progress.effort.open = null;
  const inventory = { current: run.inventory, events };
  if (inDelve && departed.battle && departed.engagement)
    spendBattleConsumables(inventory, heroSummaries(departed.battle, departed.engagement));

  return {
    ok: true,
    departed,
    destination,
    removed,
    touched: removeClosedPortals(events, [departed, destination], run),
    progress,
    inventory: discardClosedDelveKeys(inventory.current, removed, events),
    events,
    effects: [],
  };
}
