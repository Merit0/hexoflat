import { findShortestPath } from '@hexoflat/engine/hero-movement/pathfinding-service';
import { willZoneCharges, type WillZoneContext } from '@hexoflat/engine/knowledge/will-zone';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { i18n } from '@/i18n';

export function walkShortageText(will: number): string {
  return will === 0 ? i18n.global.t('effort.longRoute') : i18n.global.t('moveBlocked.noWill');
}

export function walkNeedsWill(
  map: HexMapModel,
  from: IHexCoordinates,
  target: IHexCoordinates,
  will: { current: number; zone: WillZoneContext },
): boolean {
  return (
    will.current === 0 &&
    willZoneCharges(will.zone) &&
    findShortestPath(map, from, target, null) !== null
  );
}
