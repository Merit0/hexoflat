import type { InventoryState } from '../inventory/inventory-state';
import { resolveHeroStats } from '../tokens/equipment/hero-stats';
import { hexDistance } from '../utils/hex-utils';
import { BASE_FOG_RADIUS } from './fog-service';
import type { IHexCoordinates } from './interfaces/hex-tile-config-interface';
import type HexMapModel from './models/hex-map-model';

export interface HeroSight {
  readonly equip: Partial<InventoryState['equip']>;
}

export function heroFogRadius(sight: HeroSight): number {
  const stats = resolveHeroStats(Object.values(sight.equip));
  return BASE_FOG_RADIUS + stats.fogRadius;
}

export function revealHeroSight(
  map: HexMapModel,
  center: IHexCoordinates,
  sight: HeroSight,
): IHexCoordinates[] {
  const radius = heroFogRadius(sight);
  const revealed: IHexCoordinates[] = [];
  for (const tile of map.tiles) {
    if (hexDistance(center, tile.coordinates) > radius) continue;
    tile.isRevealed = true;
    revealed.push(tile.coordinates);
  }
  return revealed;
}
