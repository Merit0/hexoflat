import {
  clientWorldSnapshotSchema,
  type ClientWorldSnapshot,
} from '@hexoflat/engine/world/server-world';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import type { WorldCommandResult } from '@/services/inventory/world-command-result';
import { readonly, type DeepReadonly } from 'vue';

export type BoardSnapshot = DeepReadonly<ClientWorldSnapshot>;

type Cell = NonNullable<BoardSnapshot['heroCoordinates']>;

class InvalidReachError extends Error {
  readonly code = 'INVALID_REACH_CHAIN';
}

export function pathOf(reach: BoardSnapshot['reach'], target: Cell): Cell[] {
  const entries = new Map(reach.map((entry) => [coordinateKey(entry.at), entry]));
  const destination = entries.get(coordinateKey(target));
  if (!destination) return [];

  const path = [destination.at];
  let at = destination.at;
  for (let steps = destination.steps; steps > 0; steps -= 1) {
    const entry = entries.get(coordinateKey(at));
    if (entry?.steps !== steps) throw new InvalidReachError('Invalid reach parent');
    at = entry.via;
    path.push(at);
  }
  if (entries.has(coordinateKey(at))) throw new InvalidReachError('Invalid reach origin');
  return path;
}

export class InvalidBoardSnapshotError extends Error {
  readonly code = 'INVALID_BOARD_SNAPSHOT';

  constructor(cause: unknown) {
    super('Invalid client board snapshot', { cause });
    this.name = 'InvalidBoardSnapshotError';
  }
}

export function parseBoardSnapshot(input: unknown): BoardSnapshot {
  const result = clientWorldSnapshotSchema.safeParse(input);
  if (!result.success) throw new InvalidBoardSnapshotError(result.error);
  return readonly(result.data);
}

export function updateBoardSnapshot(
  board: BoardSnapshot,
  result: WorldCommandResult,
): BoardSnapshot {
  const hero = result.hero;
  const revealed = new Map(
    result.revealed.map((cell) => [
      coordinateKey(cell.coordinates),
      { ...cell, coordinates: { ...cell.coordinates } },
    ]),
  );
  return readonly({
    ...board,
    reach: result.reach === undefined ? board.reach : structuredClone(result.reach),
    cells: revealed.size
      ? board.cells.map((cell) => revealed.get(coordinateKey(cell.coordinates)) ?? cell)
      : board.cells,
    heroCoordinates:
      hero?.mapId === board.boardId && hero.locationKey === board.locationKey
        ? hero.coordinates && { ...hero.coordinates }
        : board.heroCoordinates,
    engagement:
      result.engagement === undefined ? board.engagement : structuredClone(result.engagement),
  });
}
