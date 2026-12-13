import type { THexobject } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import type { DomainEvent } from '@hexoflat/engine/commands/types';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { IHexTile } from '@hexoflat/engine/map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import type { SerializedWorld } from '@hexoflat/engine/world/server-world';

let pending: { boardKey: string; tiles: Set<string> } | null = null;

export function queueDescentReveal(
  boardKey: string,
  tiles: SerializedWorld['map']['tiles'],
  events: readonly DomainEvent[],
): void {
  const targets = new Set<string>();
  for (const event of events) {
    if (event.type !== 'EFFECT_APPLIED') continue;
    const effect = event.payload as { effectId?: string; target?: IHexCoordinates } | undefined;
    if (effect?.effectId === 'reveal-object' && effect.target)
      targets.add(coordinateKey(effect.target));
  }
  if (!targets.size) return;
  const revealed = tiles.flatMap(({ coordinates, hexobject, isRevealed }) => {
    if (!isRevealed || !coordinates || hexobject?.hexobjectKey !== HEXOBJECT_KEYS.DELVE_DESCENT)
      return [];
    const key = coordinateKey(coordinates);
    return targets.has(key) ? [key] : [];
  });
  if (revealed.length) pending = { boardKey, tiles: new Set(revealed) };
}

export function takeDescentReveal(
  boardKey: string | null,
  tile: IHexTile,
  object: THexobject | null,
): boolean {
  if (
    !pending ||
    pending.boardKey !== boardKey ||
    !tile.isRevealed ||
    object?.hexobjectKey !== HEXOBJECT_KEYS.DELVE_DESCENT
  )
    return false;
  const matches = pending.tiles.delete(coordinateKey(tile.coordinates));
  if (!pending.tiles.size) pending = null;
  return matches;
}

export function clearBoardReveals(): void {
  pending = null;
}
