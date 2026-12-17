import {
  clientWorldSnapshotSchema,
  type ClientWorldSnapshot,
} from '@hexoflat/engine/world/server-world';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import type { WorldCommandResult } from '@/services/inventory/world-command-result';
import { readonly, type DeepReadonly } from 'vue';

export type BoardSnapshot = DeepReadonly<ClientWorldSnapshot>;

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
