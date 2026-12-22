import { DEFAULT_TERRAIN, isTerrainPassable, type TerrainId } from '../boards/terrain';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { worldDropContext } from '../world/server-world';
import { coordinateKey } from '../utils/hex-utils';
import type { ServerWorld } from '../world/server-world';
import type { SeekerField, SeekerFloor } from './quest-state';

export interface SeekerFieldView extends SeekerFloor {
  background: string;
  exit: IHexCoordinates;
  blocked: { hex: IHexCoordinates; terrain: TerrainId }[];
  border: { hex: IHexCoordinates; objectKey: THexobjectKey }[];
}

export interface SeekerEntrance {
  field: SeekerField;
  start: IHexCoordinates;
}

export function cloneWorldField(
  world: Pick<ServerWorld, 'locationKey' | 'descriptor' | 'dropContext' | 'map'>,
  door: IHexCoordinates,
): SeekerField {
  return {
    origin: world.locationKey,
    mapTier: worldDropContext(world).mapTier,
    dropContext: worldDropContext(world),
    background: world.map.background || '/hex-assets/board-hexes/stone-hex.png',
    exit: { columnIndex: door.columnIndex, rowIndex: door.rowIndex },
    tiles: world.map.cells.map((tile) => {
      const hex = {
        columnIndex: tile.coordinates.columnIndex,
        rowIndex: tile.coordinates.rowIndex,
      };
      return tile.cellType === DEFAULT_TERRAIN ? { hex } : { hex, terrain: tile.cellType };
    }),
  };
}

export function seekerFieldView(field: SeekerField): SeekerFieldView {
  const exitKey = coordinateKey(field.exit);
  const floor: IHexCoordinates[] = [];
  const blocked: SeekerFieldView['blocked'] = [];
  for (const tile of field.tiles) {
    if (coordinateKey(tile.hex) === exitKey) continue;
    if (isTerrainPassable(tile.terrain)) floor.push(tile.hex);
    else blocked.push({ hex: tile.hex, terrain: tile.terrain ?? DEFAULT_TERRAIN });
  }
  return {
    floor,
    background: field.background,
    exit: field.exit,
    blocked,
    border: [{ hex: field.exit, objectKey: HEXOBJECT_KEYS.CAMPING_ENTRANCE }],
  };
}
