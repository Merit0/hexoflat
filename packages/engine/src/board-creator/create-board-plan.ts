import { BoardCellMap } from './board-cell-map';
import type { BoardPlan, CellPiece, ShapeResult } from './board-plan';
import { BoardTrace } from './board-trace';
import { pieceStreamOf, type PieceStep } from './piece-stream';

export interface CellStep extends PieceStep {
  readonly piece: CellPiece<unknown>;
  readonly params: unknown;
}

export interface BoardPlanInput {
  readonly frame: BoardPlan['frame'];
  readonly steps: readonly CellStep[];
  readonly seed: string;
}

export type BoardPlanResult =
  | { readonly ok: true; readonly plan: BoardPlan }
  | (Extract<ShapeResult, { ok: false }> & { readonly check: string });

export function createBoardPlan({ frame, steps, seed }: BoardPlanInput): BoardPlanResult {
  const plan: BoardPlan = {
    frame,
    cellMap: new BoardCellMap(),
    border: new Set(),
    regions: [],
    links: [],
    trace: new BoardTrace(),
  };
  for (const step of steps) {
    const result = step.piece.run(plan, step.params, pieceStreamOf(step, seed));
    if (result && !result.ok) return { ...result, check: step.kind };
  }
  return { ok: true, plan };
}
