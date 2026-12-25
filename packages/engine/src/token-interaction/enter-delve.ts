import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { delveProfileOf } from '../content/delves';
import type { DelveOutcome } from '../delves/delve-commands';
import { currentLevelOf, delveEntranceId } from '../delves/delve-record';
import { EHexActionType } from '../enums/hex-action-type';
import { actionWillCost, spendWill } from '../knowledge/will';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { DELVE_LOCATION } from '../registry/location-key';
import { requireArrival } from '../world/board-arrival';
import { changeBoard, refuse } from '../world/change-board';
import { createDelveWorld } from '../world/delve-world';
import { returnHexOf } from '../world/hero-presence';
import type { ServerWorld } from '../world/server-world';
import { tokenOn } from '../world/token-commands';
import { passVisit } from '../world/travel';
import type { TravelOutcome, TravelRun } from '../world/travel-types';

type EnteredDelve = Extract<DelveOutcome, { ok: true }>['entered'];

function assertKnownScheme(entrance: THexobject | null): void {
  const isConstruction = entrance?.groupType === EHexobjectGroup.CONSTRUCTION;
  delveProfileOf(isConstruction ? entrance.construction.delveProfileId : undefined);
}

function delveWorldOf(run: TravelRun, entered: EnteredDelve): ServerWorld | null {
  if (!entered) return null;
  const { record, fresh } = entered;
  if (fresh) return createDelveWorld(record, run.heroId, run.inventory, run.game);
  return run.loadById(currentLevelOf(record).mapId);
}

export function enterDelve(
  run: TravelRun,
  heroAt: IHexCoordinates,
  cell: HexTileModel,
): TravelOutcome {
  const { map, locationKey } = run.world;
  const entrance = tokenOn(map, cell);
  assertKnownScheme(entrance);
  const progress = structuredClone(run.progress);
  const price = actionWillCost(entrance, EHexActionType.ENTER);
  const ref = delveEntranceId(locationKey, cell.coordinates);
  const paid = spendWill(progress.knowledge, price, 'entry', ref);
  if (!paid.ok) return refuse('INSUFFICIENT_WILL', paid.events);
  progress.knowledge.revision += 1;
  const visit = passVisit(run, cell, 'ENTER_DELVE');
  if (!visit.ok) return refuse(visit.code, visit.events);
  const destination = delveWorldOf(run, visit.entered);
  if (!destination) return refuse('NO_WORLD');
  return changeBoard(run, {
    to: DELVE_LOCATION,
    destination,
    arrival: requireArrival(returnHexOf(destination), 'TRAVEL', destination),
    leftAt: heroAt,
    via: 'portal',
    progress: { ...progress, delves: visit.delves },
    inventory: run.inventory,
    events: [...paid.events, ...visit.events],
    effects: [],
  });
}
