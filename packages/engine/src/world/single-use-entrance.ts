import type { THexobject } from '../abstraction/hexobject-abstraction';
import type { ProgressState } from '../aggregates/progress-state';
import type { DomainEvent } from '../commands/types';
import { openDelveAt, withoutClosedDelve } from '../delves/delve-record';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { croupierOf } from './game-boards';
import type { VisitCommand } from './resolve-transition';
import type { ServerWorld } from './server-world';
import { tokenCellOf, tokenOnBoard } from './token-commands';
import type { TravelRun } from './travel-types';

export type EntranceConsumed = DomainEvent<
  'ENTRANCE_CONSUMED',
  { heroId: string; tokenId: string; hexobjectKey: THexobjectKey; at: IHexCoordinates }
>;

const SUCCESSFUL_RETURNS: readonly VisitCommand[] = ['LEAVE_DELVE', 'EXIT_BOSS_DELVE'];

function isSingleUse(token: THexobject | null): token is THexobject {
  const { activeFace, lifecycle } = token?.twoSided ?? {};
  return activeFace === 'BACK' && lifecycle?.consumeOn === 'SUCCESSFUL_RETURN';
}

export function singleUseOriginOf({ map }: ServerWorld, tokenId: string): string | undefined {
  return isSingleUse(tokenOnBoard(map, tokenId)) ? tokenId : undefined;
}

export function consumeOrigin(
  { world, progress: before, heroId }: TravelRun,
  { map }: ServerWorld,
  command: VisitCommand,
  progress: ProgressState,
): EntranceConsumed[] {
  if (!SUCCESSFUL_RETURNS.includes(command)) return [];
  const { originTokenId, entranceId } = openDelveAt(before.delves, world.map.id) ?? {};
  const token = originTokenId ? tokenOnBoard(map, originTokenId) : null;
  if (!entranceId || !isSingleUse(token)) return [];
  const { id: tokenId, hexobjectKey } = token;
  const at = { ...tokenCellOf(map, tokenId)!.coordinates };
  croupierOf(map).removeToken(map, tokenId);
  if (progress.delves) progress.delves = withoutClosedDelve(progress.delves, entranceId);
  return [{ type: 'ENTRANCE_CONSUMED', payload: { heroId, tokenId, hexobjectKey, at } }];
}
