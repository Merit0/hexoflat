import type { DomainEvent } from '../commands/types';
import { revealEntryTile } from '../map/fog-service';
import { revealHeroSight, type HeroSight } from '../map/hero-fog';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
import type { ServerWorld } from './server-world';

export type FogRevealReason = 'arrival' | 'step' | 'portal' | 'respawn';

export function revealForHero(
  world: Pick<ServerWorld, 'mapId' | 'map' | 'descriptor'>,
  at: IHexCoordinates,
  sight: HeroSight,
  reason: FogRevealReason,
): DomainEvent[] {
  const hidden = new Set(
    world.map.tiles
      .filter((tile) => !tile.isRevealed)
      .map((tile) => coordinateKey(tile.coordinates)),
  );
  revealHeroSight(world.map, at, sight);
  if (reason !== 'step') revealEntryTile(world.map);
  if (world.descriptor?.kind !== 'STATIC') return [];
  const coords = world.map.tiles
    .filter((tile) => tile.isRevealed && hidden.has(coordinateKey(tile.coordinates)))
    .map((tile) => ({ ...tile.coordinates }));
  return coords.length
    ? [{ type: 'FOG_REVEALED', payload: { mapId: world.mapId, coords, reason } }]
    : [];
}
