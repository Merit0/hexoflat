import type HexMapModel from './models/hex-map-model';
import type { IHexCoordinates } from './interfaces/hex-tile-config-interface';
import { isTerrainAlwaysVisible } from '../boards/terrain';
import { tokenOn } from '../world/token-commands';

export const BASE_FOG_RADIUS = 1;

export function initFog(map: HexMapModel): IHexCoordinates[] {
  const revealed = map.fogPolicy === 'ALL_REVEALED';
  for (const tile of map.cells)
    tile.isRevealed =
      revealed || isTerrainAlwaysVisible(tile.cellType) || !!tokenOn(map, tile)?.alwaysVisible;

  return map.cells.map((tile) => tile.coordinates);
}
