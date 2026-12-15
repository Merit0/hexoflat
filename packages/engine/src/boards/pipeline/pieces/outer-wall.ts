import type { IHexCoordinates } from '../../../map/interfaces/hex-tile-config-interface';
import type { THexobjectKey } from '../../../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors, hexDistance } from '../../../utils/hex-utils';
import type { SeededRandom } from '../../../utils/random-seeded';
import { parseCoordinateKey } from '../../board-cell-map';
import { isFloor } from '../piece-utils';
import type { BoardDraft, BoardRegion } from '../types';

export function wallsOfRegion(draft: BoardDraft, region: BoardRegion): IHexCoordinates[] {
  const { wallObject } = draft;
  if (!wallObject) return [];
  const roomFloor = new Set(
    region.cells.filter((cell) => isFloor(draft, cell)).map((cell) => coordinateKey(cell)),
  );
  const walls = [...draft.cellMap.entries()]
    .filter(([, cell]) => cell.exists && cell.hexobject?.hexobjectKey === wallObject)
    .map(([key]) => parseCoordinateKey(key))
    .filter((wall) => getHexNeighbors(wall).some((n) => roomFloor.has(coordinateKey(n))));
  const onTheEdge = walls.filter((wall) =>
    getHexNeighbors(wall).some((n) => !draft.cellMap.get(n)?.exists),
  );
  return onTheEdge.length ? onTheEdge : walls;
}

export function pickOutermost(
  draft: BoardDraft,
  walls: readonly IHexCoordinates[],
  rng: SeededRandom,
): IHexCoordinates | undefined {
  const middle = {
    columnIndex: Math.floor(draft.frame.columns / 2),
    rowIndex: Math.floor(draft.frame.rows / 2),
  };
  const outermost = Math.max(...walls.map((wall) => hexDistance(wall, middle)));
  const rim = walls.filter((wall) => hexDistance(wall, middle) === outermost);
  return rim[Math.floor(rng() * rim.length)];
}

export function setInWall(
  draft: BoardDraft,
  cell: IHexCoordinates,
  hexobjectKey: THexobjectKey,
  pieceId: string,
  cover?: THexobjectKey,
): void {
  draft.cellMap.set(cell, {
    ...draft.cellMap.get(cell),
    exists: true,
    hexobject: { hexobjectKey, ...(cover ? { cover } : {}) },
  });
  draft.trace.record(cell, { stage: 'gates', pieceId, note: hexobjectKey });
}
