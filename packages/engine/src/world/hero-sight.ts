import type { InventoryState } from '../inventory/inventory-state';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { resolveHeroStats } from '../tokens/equipment/hero-stats';
import { hexDistance } from '../utils/hex-utils';

const BASE_SIGHT_RADIUS = 1;

export interface HeroSight {
  readonly equip: Partial<InventoryState['equip']>;
}

export function heroSightRadius(sight: HeroSight): number {
  return BASE_SIGHT_RADIUS + resolveHeroStats(Object.values(sight.equip)).fogRadius;
}

export function cellsInSight(
  map: HexMapModel,
  center: IHexCoordinates,
  sight: HeroSight,
): IHexCoordinates[] {
  const radius = heroSightRadius(sight);
  return map.cells
    .map(({ coordinates }) => coordinates)
    .filter((at) => hexDistance(center, at) <= radius);
}
