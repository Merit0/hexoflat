import type { THexobject } from '../abstraction/hexobject-abstraction';
import { getMeta } from '../content/content-accessors';
import type { EntryRequirement } from '../content/entry-requirement';
import { teleportRefusal } from '../hero-portal/options';
import { LOCATION_DIMENSIONS } from '../registry/location-key';
import { assertNever } from '../utils/assert-never';
import type { TravelRun } from '../world/travel-types';

function isMet({ progress }: TravelRun, { kind }: EntryRequirement): boolean {
  switch (kind) {
    case 'TELEPORT':
      return teleportRefusal(progress) === null;
    default:
      return assertNever(kind);
  }
}

export function entryRefusal(run: TravelRun, gate: THexobject | null): string | null {
  if (!gate) return null;
  const dimension = LOCATION_DIMENSIONS[run.world.locationKey];
  const unmet = getMeta(gate.hexobjectKey).enter?.requires?.find(
    (requirement) => requirement.freeFrom !== dimension && !isMet(run, requirement),
  );
  return unmet?.refusal ?? null;
}
