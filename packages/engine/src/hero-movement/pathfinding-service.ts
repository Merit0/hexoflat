import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { cellIndexOf, type CellIndex } from '../boards/board-queries';
import { stepNeighbours, type ExploredCells } from '../world/cell-entry';
import { coordinateKey } from '../utils/hex-utils';

interface HeroPathNode {
  readonly at: IHexCoordinates;
  readonly steps: number;
  readonly parent: HeroPathNode | null;
}

export function shortestPathTree(
  board: ExploredCells,
  cells: CellIndex,
  from: IHexCoordinates,
  maxSteps = Number.POSITIVE_INFINITY,
): ReadonlyMap<string, HeroPathNode> {
  const root: HeroPathNode = { at: from, steps: 0, parent: null };
  const nodes = new Map([[coordinateKey(from), root]]);
  const queue = [root];

  for (const current of queue) {
    if (current.steps >= maxSteps || !cells.has(coordinateKey(current.at))) continue;
    for (const neighbour of stepNeighbours(cells, current.at, board)) {
      const key = coordinateKey(neighbour.coordinates);
      if (nodes.has(key)) continue;
      const node = { at: neighbour.coordinates, steps: current.steps + 1, parent: current };
      nodes.set(key, node);
      queue.push(node);
    }
  }

  return nodes;
}

export function heroPathTo(node: HeroPathNode | undefined): IHexCoordinates[] | null {
  if (!node) return null;
  const path = [];
  for (let current: HeroPathNode | null = node; current; current = current.parent)
    path.push({ ...current.at });
  return path.reverse();
}

export function findShortestPath(
  board: ExploredCells,
  start: IHexCoordinates,
  target: IHexCoordinates,
  maxSteps?: number | null,
): IHexCoordinates[] | null {
  const limit =
    typeof maxSteps === 'number' && Number.isFinite(maxSteps)
      ? Math.max(0, Math.floor(maxSteps))
      : Number.POSITIVE_INFINITY;
  return heroPathTo(
    shortestPathTree(board, cellIndexOf(board), start, limit).get(coordinateKey(target)),
  );
}
