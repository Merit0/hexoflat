import { croupierOf } from '../world/game-boards';
import type { ProgressState } from '../aggregates/progress-state';
import type { DomainEvent } from '../commands/types';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { tokenOnBoard } from '../world/token-commands';
import type { WorldFinders } from '../world/world-finders';
import type { WorldRun } from '../world/world-commands';

type PairRun = Pick<WorldRun, 'world' | 'heroId'> & Pick<WorldFinders, 'loadById'>;

export function settleReturnPair(
  run: PairRun,
  progress: ProgressState,
  events: DomainEvent[],
  destinationId?: string,
  portalId?: string,
) {
  const pair = progress.returnPair;
  if (!pair || (portalId === pair.origin.tokenId && destinationId === pair.camp.mapId)) return;
  for (const { mapId, tokenId } of [pair.origin, pair.camp]) {
    const board = run.world.map.id === mapId ? run.world : run.loadById(mapId);
    if (
      board &&
      tokenOnBoard(board.map, tokenId)?.hexobjectKey === HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT
    )
      croupierOf(board.map).removeToken(board.map, tokenId);
  }
  delete progress.returnPair;
  events.push({ type: 'HERO_PORTALS_REMOVED', payload: { heroId: run.heroId } });
}
