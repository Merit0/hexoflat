import { croupierOf } from '../world/game-boards';
import type { ProgressState } from '../aggregates/progress-state';
import type { DomainEvent } from '../commands/types';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { ServerWorld } from '../world/server-world';
import { tokenOnBoard } from '../world/token-commands';
import type { WorldFinders } from '../world/world-finders';
import type { WorldRun } from '../world/world-commands';

export type BoardById = (mapId: string) => ServerWorld | null;

export function boardByIdOf({
  world,
  loadById,
}: Pick<WorldRun, 'world'> & Pick<WorldFinders, 'loadById'>): BoardById {
  return (mapId) => (world.map.id === mapId ? world : loadById(mapId));
}

export function closeHeroPortal(
  boardById: BoardById,
  progress: ProgressState,
  events: DomainEvent[],
): void {
  const { heroPortal } = progress;
  if (!heroPortal) return;
  for (const { mapId, tokenId } of [heroPortal.origin, heroPortal.camp]) {
    const map = boardById(mapId)?.map;
    if (map && tokenOnBoard(map, tokenId)?.hexobjectKey === HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT)
      croupierOf(map).removeToken(map, tokenId);
  }
  delete progress.heroPortal;
  events.push({
    type: 'HERO_PORTALS_REMOVED',
    payload: { heroId: progress.knowledge.heroId },
  });
}
