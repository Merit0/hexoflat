import type HexMapModel from './models/hex-map-model';
import type { IHexCoordinates } from './interfaces/hex-tile-config-interface';
import type { IHexMapPlacement } from '../abstraction/hex-map-placement';
import { coordinateKey } from '../utils/hex-utils';
import { isTerrainAlwaysVisible } from '../boards/terrain';
import { tokenOn } from '../world/token-commands';

export const BASE_FOG_RADIUS = 1;

export function initFog(map: HexMapModel): IHexCoordinates[] {
  const revealed = map.fogPolicy === 'ALL_REVEALED';
  for (const tile of map.cells)
    tile.isRevealed =
      revealed || isTerrainAlwaysVisible(tile.terrain) || !!tokenOn(map, tile)?.alwaysVisible;

  return map.cells.map((tile) => tile.coordinates);
}

export function revealEntryTile(map: HexMapModel): IHexCoordinates | null {
  const entryPlacement: IHexMapPlacement | undefined =
    map.config?.find((placement: IHexMapPlacement) => placement.entry?.type === 'DEFAULT') ??
    map.config?.find((placement: IHexMapPlacement) => placement.entry?.type === 'SECRET');

  const entryCoordinates = entryPlacement?.coordinates?.[0];
  if (!entryCoordinates) return null;

  const tile = map.cells.find(
    (candidate) => coordinateKey(candidate.coordinates) === coordinateKey(entryCoordinates),
  );
  if (!tile) return null;

  tile.isRevealed = true;
  return tile.coordinates;
}
