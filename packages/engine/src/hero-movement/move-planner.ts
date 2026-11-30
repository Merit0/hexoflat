import type HexMapModel from '../map/models/hex-map-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
import { isTraversableTile } from './movement-grid';

/**
 * Whether a hero may end a move on a tile, and how it would get there.
 *
 * These are rules, so they live in the engine: the same question has to be
 * answerable by the server when it validates a co-op client's move, and by a
 * replay reconstructing a past turn. The store above keeps only the parts
 * that are genuinely presentation — the step animation and the bookkeeping
 * that follows each step.
 */

/**
 * A tile is enterable when it exists, the hero can see it, nothing solid
 * occupies it, and it is not the camp entrance (which is a transition
 * trigger rather than somewhere to stand).
 */
export function isEnterableTile(map: HexMapModel, target: IHexCoordinates): boolean {
  const targetKey = coordinateKey(target);
  const tile = map.tiles.find((t) => coordinateKey(t.coordinates) === targetKey);

  return isTraversableTile(tile);
}
