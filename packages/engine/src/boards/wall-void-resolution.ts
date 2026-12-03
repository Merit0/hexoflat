import { getHexNeighbors } from '../utils/hex-utils';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { parseCoordinateKey, type BoardCellMap } from './board-cell-map';
import type { ResolvedCell } from './resolved-cell';

function isWall(cell: ResolvedCell | undefined, wall: THexobjectKey): boolean {
  return !!cell?.exists && cell.hexobject?.hexobjectKey === wall;
}

function isGroundLike(cell: ResolvedCell | undefined, wall: THexobjectKey): boolean {
  return !!cell?.exists && !isWall(cell, wall);
}

/** §3.4 step 7: a wall cell with no passable (ground) neighbour anywhere on the board is outside the playable space and becomes void instead of a floating wall tile. */
export function resolveDeepWallsToVoid(cellMap: BoardCellMap, wall: THexobjectKey): void {
  const toClear: string[] = [];

  for (const [key, cell] of cellMap.entries()) {
    if (!isWall(cell, wall)) continue;

    const hasGroundNeighbour = getHexNeighbors(parseCoordinateKey(key)).some((neighbor) =>
      isGroundLike(cellMap.get(neighbor), wall),
    );
    if (!hasGroundNeighbour) toClear.push(key);
  }

  for (const key of toClear) cellMap.delete(parseCoordinateKey(key));
}
