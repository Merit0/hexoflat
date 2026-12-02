import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { stampPlacedTokenIds } from '../boards/token-ids';
import type HexMapModel from '../map/models/hex-map-model';
import type { Engagement } from '../squads/engagement';

type Rename = (id: string) => string;

function renameGuards(object: THexobject | null, rename: Rename): void {
  if (object?.groupType !== EHexobjectGroup.CREATURE || !object.creature.guards) return;
  object.creature.guards = rename(object.creature.guards);
}

function renamedEngagement(engagement: Engagement, rename: Rename): Engagement {
  const squads = engagement.squads?.map(({ coordinates, hexobject }) => {
    const copy = structuredClone(hexobject) as THexobject;
    copy.id = rename(copy.id);
    renameGuards(copy, rename);
    return { coordinates, hexobject: copy };
  });
  return {
    ...engagement,
    squadId: rename(engagement.squadId),
    ...(engagement.squadIds ? { squadIds: engagement.squadIds.map(rename) } : {}),
    ...(squads ? { squads } : {}),
  };
}

export function adoptDelveTokenIds(world: {
  map: HexMapModel;
  mapId: string;
  engagement: Engagement | null;
}): void {
  const renamed = stampPlacedTokenIds(world.map, world.mapId);
  const rename: Rename = (id) => renamed.get(id) ?? id;
  for (const tile of world.map.tiles) {
    renameGuards(tile.hexobject, rename);
    renameGuards(tile.hiddenObject, rename);
  }
  if (world.engagement) world.engagement = renamedEngagement(world.engagement, rename);
  world.map.tokenIds = { boardId: world.mapId, next: 1 };
}
