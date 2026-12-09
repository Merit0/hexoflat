import type { DomainEvent } from '../commands/types';
import { isDelveLocation } from '../registry/location-key';
import { discardClosedDelveKeys } from '../delves/delve-keys';
import { openDelveLevels } from '../delves/delve-record';
import { closeEvent } from '../portal/apply-portal';
import { heroSummaries, spendBattleConsumables } from '../squads/squad-battle';
import type { TravelOutcome, TravelRun } from './travel-types';
import { removeClosedPortals } from './world-leave';
import { boardAt, closedVisitBoards, heroJourneyOf, homeOf } from './journey';
import { presenceOn } from './board-arrival';
import { carryHero, heroCellOf, returnHexOf } from './hero-presence';

export function resetDelvesWorld(run: TravelRun): TravelOutcome {
  const { world: departed, heroId } = run;
  const progress = structuredClone(run.progress);
  const inDelve = isDelveLocation(departed.locationKey);
  const destination = inDelve ? boardAt(run, homeOf(heroJourneyOf(progress, departed))) : departed;
  const arrival =
    destination &&
    (destination === departed ? heroCellOf(departed, heroId) : returnHexOf(destination));
  if (!destination || !arrival) return { ok: false, code: 'NO_POSITION', effects: [], events: [] };

  const released = Object.values(openDelveLevels(progress.delves)).flat();
  if (progress.delves) progress.delves.records = {};
  carryHero(departed, destination, heroId, arrival);
  progress.presence = presenceOn(destination);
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
