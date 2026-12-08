import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { stampPlacedTokenIds } from '../boards/token-ids';
import type HexMapModel from '../map/models/hex-map-model';
import type { Engagement } from '../squads/engagement';
import { tokenOn } from './token-commands';

type Rename = (id: string) => string;

function renameGuards(object: THexobject | null, rename: Rename): void {
  if (object?.groupType !== EHexobjectGroup.CREATURE || !object.creature.guards) return;
  object.creature.guards = rename(object.creature.guards);
}

function renamedEngagement(engagement: Engagement, rename: Rename): Engagement {
  return {
    ...engagement,
    squadId: rename(engagement.squadId),
    ...(engagement.squadIds ? { squadIds: engagement.squadIds.map(rename) } : {}),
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
    renameGuards(tokenOn(world.map, tile), rename);
    renameGuards(tokenOn(world.map, tile, 'COVERED'), rename);
  }
  for (const placement of world.map.config) {
    const overrides = placement.hexobject?.overrides;
    if (typeof overrides?.guards === 'string') overrides.guards = rename(overrides.guards);
  }
  if (world.engagement) world.engagement = renamedEngagement(world.engagement, rename);
  world.map.tokenIds = { boardId: world.mapId, next: 1 };
}
