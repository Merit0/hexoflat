import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { createContainer } from '../containers';
import { getPrototype } from '../content/content-accessors';
import { lootTableOf } from '../content/loot-tables.content';
import type HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { DropContext } from '../tokens/drop-context';
import { coordinateKey, offsetToAxial } from '../utils/hex-utils';
import { placedSquads } from '../squads/squad-state';
import { changeTokenState } from '../world/token-commands';
import { tokenOn } from '../world/token-commands';

export function createChestContainers(
  map: HexMapModel,
  source: { seed: string; sourceId: string; dropContext: DropContext },
): void {
  const guarded = new Set(placedSquads(map).map(({ squad }) => squad.creature.guards));
  for (const tile of map.tiles) {
    const object = tokenOn(map, tile);
    if (object?.hexobjectKey !== HEXOBJECT_KEYS.CHEST || object.container) continue;
    const proto = getPrototype(object.hexobjectKey);
    const tableId =
      proto.groupType === EHexobjectGroup.CONSTRUCTION ? proto.construction.lootTableId : undefined;
    const key = coordinateKey(tile.coordinates);
    const container = createContainer({
      id: key,
      kind: 'chest',
      at: offsetToAxial(tile.coordinates),
      tables: [lootTableOf(tableId)],
      seed: source.seed,
      sourceId: source.sourceId,
      targetKey: key,
      dropContext: source.dropContext,
    });
    changeTokenState('CROUPIER', map, tile, {
      ...object,
      container: guarded.has(object.id) ? { ...container, delveKey: true } : container,
    });
  }
}
