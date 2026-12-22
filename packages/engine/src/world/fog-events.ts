import type { DomainEvent } from '../commands/types';
import { boardKeepsFog } from './board-fog';
import { explorerOf } from './game-boards';
import type { ServerWorld } from './server-world';

type FogWorld = Pick<ServerWorld, 'map' | 'descriptor' | 'locationKey'>;

export function fogRevealedSince(world: FogWorld, revealCount: number): DomainEvent[] {
  if (!boardKeepsFog(world)) return [];
  return explorerOf(world.map)
    .revealsSince(revealCount)
    .map(({ reason, cells }) => ({
      type: 'FOG_REVEALED',
      payload: { mapId: world.map.id, coords: cells.map((at) => ({ ...at })), reason },
    }));
}
