import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import {
  cellIndexOf,
  enterableNeighbours,
  HERO_STEP,
  type BoardCells,
  type CellIndex,
} from '../boards/board-queries';
import { coordinateKey } from '../utils/hex-utils';

interface PathNode {
  readonly at: IHexCoordinates;
  readonly steps: number;
  readonly parent: PathNode | null;
}

export function shortestPathTree(
  board: BoardCells,
  cells: CellIndex,
  from: IHexCoordinates,
  maxSteps = Number.POSITIVE_INFINITY,
): ReadonlyMap<string, PathNode> {
  const root: PathNode = { at: from, steps: 0, parent: null };
  const nodes = new Map([[coordinateKey(from), root]]);
  const queue = [root];

  for (const current of queue) {
    if (current.steps >= maxSteps || !cells.has(coordinateKey(current.at))) continue;
    for (const neighbour of enterableNeighbours(cells, current.at, HERO_STEP, board)) {
      const key = coordinateKey(neighbour.coordinates);
      if (nodes.has(key)) continue;
      const node = { at: neighbour.coordinates, steps: current.steps + 1, parent: current };
      nodes.set(key, node);
      queue.push(node);
    }
  }

  return nodes;
}

export function pathTo(node: PathNode | undefined): IHexCoordinates[] | null {
  if (!node) return null;
  const path = [];
  for (let current: PathNode | null = node; current; current = current.parent)
    path.push({ ...current.at });
  return path.reverse();
}

export function findShortestPath(
  board: BoardCells,
  start: IHexCoordinates,
  target: IHexCoordinates,
  maxSteps?: number | null,
): IHexCoordinates[] | null {
  const limit =
    typeof maxSteps === 'number' && Number.isFinite(maxSteps)
      ? Math.max(0, Math.floor(maxSteps))
      : Number.POSITIVE_INFINITY;
  return pathTo(
    shortestPathTree(board, cellIndexOf(board), start, limit).get(coordinateKey(target)),
  );
}
