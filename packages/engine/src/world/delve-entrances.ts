import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { drawnDelveEntrances } from '../content/boards/delve-entrance-spots';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { coordinateKey } from '../utils/hex-utils';

export function installDelveEntrances(
  map: HexMapModel,
  locationKey: LocationKey,
  hero: IHexCoordinates | null,
): IHexCoordinates[] {
  const installed: IHexCoordinates[] = [];
  for (const { hex, profileId } of drawnDelveEntrances(locationKey)) {
    const key = coordinateKey(hex);
    const tile = map.tiles.find((candidate) => coordinateKey(candidate.coordinates) === key);
    if (!tile) continue;
    const object = tile.hexobject;
    if (!object) {
      if (hero && coordinateKey(hero) === key) continue;
      tile.hexobject = HexObjectFactory.create(HEXOBJECT_KEYS.CAVE_ENTRANCE, hex, {
        delveProfileId: profileId,
      });
    } else if (
      object.hexobjectKey === HEXOBJECT_KEYS.CAVE_ENTRANCE &&
      object.groupType === EHexobjectGroup.CONSTRUCTION &&
      object.construction.delveProfileId === undefined
    ) {
      object.construction.delveProfileId = profileId;
    } else {
      continue;
    }
    installed.push({ ...hex });
  }
  return installed;
}
