import type { DomainEvent } from '../commands/types';
import { revealEntryTile } from '../map/fog-service';
import { revealHeroSight, type HeroSight } from '../map/hero-fog';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { coordinateKey } from '../utils/hex-utils';
import { boardKeepsFog } from './board-fog';
import type { ServerWorld } from './server-world';

export type FogRevealReason = 'arrival' | 'step' | 'portal' | 'respawn' | 'chest';

type FogWorld = Pick<ServerWorld, 'mapId' | 'map' | 'descriptor' | 'locationKey'>;

export function hiddenCellsOf(map: HexMapModel): Set<string> {
  return new Set(
    map.tiles.filter((tile) => !tile.isRevealed).map((tile) => coordinateKey(tile.coordinates)),
  );
}

export function fogRevealedSince(
  world: FogWorld,
  hidden: ReadonlySet<string>,
  reason: FogRevealReason,
): DomainEvent[] {
  if (!boardKeepsFog(world)) return [];
  const coords = world.map.tiles
    .filter((tile) => tile.isRevealed && hidden.has(coordinateKey(tile.coordinates)))
    .map((tile) => ({ ...tile.coordinates }));
  return coords.length
    ? [{ type: 'FOG_REVEALED', payload: { mapId: world.mapId, coords, reason } }]
    : [];
}

export function revealForHero(
  world: FogWorld,
  at: IHexCoordinates,
  sight: HeroSight,
  reason: FogRevealReason,
): DomainEvent[] {
  const hidden = hiddenCellsOf(world.map);
  revealHeroSight(world.map, at, sight);
  if (reason !== 'step') revealEntryTile(world.map);
  return fogRevealedSince(world, hidden, reason);
}
