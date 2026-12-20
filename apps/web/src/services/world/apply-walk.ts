import type {
  AppliedWorldCommandResult,
  WorldCommandResult,
} from '@/services/inventory/world-command-result';
import { updateBoardSnapshot, type BoardSnapshot } from './board-snapshot';

export function walkRevealedCells(result: WorldCommandResult): WorldCommandResult['revealed'] {
  return [...(result.walk?.steps.flatMap((step) => step.revealed) ?? []), ...result.revealed];
}

export function applyWalk(board: BoardSnapshot, result: AppliedWorldCommandResult): BoardSnapshot {
  const steps = result.walk?.steps ?? [];
  const last = steps.at(-1);
  return updateBoardSnapshot(board, {
    ...result,
    hero: last
      ? { locationKey: board.locationKey, mapId: board.boardId, coordinates: last.coordinates }
      : result.hero,
    revealed: walkRevealedCells(result),
  });
}
