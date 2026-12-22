import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { cellIndexOf } from '../boards/board-queries';
import { stepNeighbours } from '../world/cell-entry';
import { coordinateKey } from '../utils/hex-utils';
import { boardCellsWithTokens } from '../world/token-commands';

export function getReachableTileDistances(
  map: HexMapModel,
  start: IHexCoordinates,
  radius: number,
): Map<string, number> {
  const safeRadius = Math.max(0, Math.floor(radius || 0));
  const index = cellIndexOf(map);
  const tokens = boardCellsWithTokens(map);
  const startKey = coordinateKey(start);
  const distances = new Map<string, number>([[startKey, 0]]);
  const queue: IHexCoordinates[] = [{ ...start }];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentKey = coordinateKey(current);
    const currentDistance = distances.get(currentKey) ?? 0;

    if (currentDistance >= safeRadius) continue;

    for (const neighbor of stepNeighbours(index, current, tokens)) {
      const nextKey = coordinateKey(neighbor.coordinates);
      const nextDistance = currentDistance + 1;

      if (distances.has(nextKey) || nextDistance > safeRadius) continue;

      distances.set(nextKey, nextDistance);
      queue.push({ ...neighbor.coordinates });
    }
  }

  return distances;
}
