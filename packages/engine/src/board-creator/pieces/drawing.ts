import { z } from 'zod';
import { parseBoardRows } from '../../boards/board-rows';
import { WALL_SYMBOL } from '../../boards/board-symbols';
import { classifyExits } from '../../boards/exits';
import { terrainFromSymbol } from '../../boards/terrain';
import type { IHexCoordinates } from '../../map/interfaces/hex-tile-config-interface';
import { coordinateKey, parseCoordinateKey } from '../../utils/hex-utils';
import { GROUND_CELL, VOID_CELL } from '../board-cell-map';
import type { BoardPlan, CellPiece } from '../board-plan';
import { drawnCellAt } from '../drawn-cells';
import { inFrame } from '../piece-utils';

const NoParams = z.object({ kind: z.string() });
const FormDrawingParams = z.object({
  kind: z.literal('drawing'),
  drawing: z.object({ rows: z.array(z.string()) }),
});

function forEachFrameCell({ frame }: BoardPlan, visit: (at: IHexCoordinates) => void): void {
  for (let rowIndex = 0; rowIndex < frame.rows; rowIndex += 1)
    for (let columnIndex = 0; columnIndex < frame.columns; columnIndex += 1)
      visit({ columnIndex, rowIndex });
}

function drawnCellOutsideFrame(plan: BoardPlan, grid: string[][]): IHexCoordinates | undefined {
  return grid
    .flatMap((row, rowIndex) => row.map((_, columnIndex) => ({ columnIndex, rowIndex })))
    .find((at) => !inFrame(plan, at) && drawnCellAt(grid, at).exists);
}

function rowsOf({ drawnRows }: BoardPlan, piece: string): string[][] {
  if (!drawnRows) throw new Error(`${piece} needs a drawing from the form stage`);
  return drawnRows;
}

export const formDrawing: CellPiece<z.infer<typeof FormDrawingParams>> = {
  id: 'drawing',
  schema: FormDrawingParams,
  tableRule:
    'Lay out the board exactly as drawn on the sheet: every marked cell is land, blank cells are void.',
  run(plan, { drawing }) {
    const grid = parseBoardRows(drawing.rows);
    const outside = drawnCellOutsideFrame(plan, grid);
    if (outside)
      return {
        ok: false,
        code: 'DRAWING_OUTSIDE_FRAME',
        reason: `drawn cell ${coordinateKey(outside)} is outside the frame`,
      };
    plan.drawnRows = grid;
    forEachFrameCell(plan, (at) => {
      if (!drawnCellAt(grid, at).exists) {
        plan.cellMap.set(at, VOID_CELL);
        return;
      }
      const isWall = grid[at.rowIndex][at.columnIndex] === WALL_SYMBOL;
      plan.cellMap.set(at, GROUND_CELL);
      if (isWall) plan.border.add(coordinateKey(at));
      plan.trace.record(at, {
        stage: 'form',
        pieceId: 'drawing',
        note: isWall ? 'wall' : 'ground',
      });
    });
    return { ok: true };
  },
};

export const reliefDrawing: CellPiece<z.infer<typeof NoParams>> = {
  id: 'drawing',
  schema: NoParams,
  tableRule:
    'Colour the sheet as drawn: mountain and water marks are cells nobody can walk through, everything else stays open ground.',
  run(plan) {
    const grid = rowsOf(plan, 'relief:drawing');
    forEachFrameCell(plan, (at) => {
      const symbol = grid[at.rowIndex]?.[at.columnIndex];
      const cellType = symbol === undefined ? null : terrainFromSymbol(symbol);
      if (!cellType || !plan.cellMap.has(at)) return;
      plan.cellMap.set(at, { exists: true, cellType });
      plan.trace.record(at, { stage: 'relief', pieceId: 'drawing', note: cellType });
    });
  },
};

export const gatesExits: CellPiece<z.infer<typeof NoParams>> = {
  id: 'exits',
  schema: NoParams,
  tableRule:
    'Every arrow on the sheet is a path off the edge of the board; its side is the edge of the shape it sits nearest to. Standing on one at the end of a move carries you to the neighbouring board.',
  run(plan) {
    for (const [key, side] of classifyExits(rowsOf(plan, 'gates:exits'))) {
      const at = parseCoordinateKey(key);
      plan.cellMap.set(at, { ...(plan.cellMap.get(at) ?? GROUND_CELL), mapConnector: side });
      plan.trace.record(at, { stage: 'gates', pieceId: 'exits', note: `exit ${side}` });
    }
  },
};
