import { z } from 'zod';
import { CELL_TYPE_IDS, DEFAULT_CELL_TYPE, type CellTypeId } from '../../boards/cell-type';
import type { IHexCoordinates } from '../../map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors, parseCoordinateKey } from '../../utils/hex-utils';
import { GROUND_CELL } from '../board-cell-map';
import type { BoardPlan, CellPiece } from '../board-plan';
import { inFrame } from '../piece-utils';

const VoidParams = z.object({ kind: z.literal('void') });
const WallParams = z.object({
  kind: z.literal('wall'),
  enclose: z.boolean().default(false),
  terrain: z.enum(CELL_TYPE_IDS).default(DEFAULT_CELL_TYPE),
});

export const boundsVoid: CellPiece<z.infer<typeof VoidParams>> = {
  id: 'void',
  schema: VoidParams,
  tableRule: 'The board simply ends where the land ends.',
  run() {},
};

function encloseGround(plan: BoardPlan, cellType: CellTypeId): void {
  const ring: IHexCoordinates[] = [];
  for (const [key, cell] of plan.cellMap.entries()) {
    if (!cell.exists || plan.border.has(key)) continue;
    for (const neighbor of getHexNeighbors(parseCoordinateKey(key)))
      if (inFrame(plan, neighbor) && !plan.cellMap.has(neighbor)) ring.push(neighbor);
  }
  for (const at of ring) {
    plan.cellMap.set(at, { ...GROUND_CELL, cellType });
    plan.border.add(coordinateKey(at));
    plan.trace.record(at, { stage: 'bounds', pieceId: 'wall', note: 'enclose' });
  }
}

function clearDeepBorder(plan: BoardPlan): void {
  const touchesGround = (key: string) =>
    getHexNeighbors(parseCoordinateKey(key)).some(
      (neighbor) =>
        !!plan.cellMap.get(neighbor)?.exists && !plan.border.has(coordinateKey(neighbor)),
    );
  const deep = [...plan.border].filter((key) => !touchesGround(key));
  for (const key of deep) {
    plan.cellMap.delete(parseCoordinateKey(key));
    plan.border.delete(key);
  }
}

export const boundsWall: CellPiece<z.infer<typeof WallParams>> = {
  id: 'wall',
  schema: WallParams,
  tableRule:
    'The border stands only where it touches walkable floor; border hexes with no floor beside them are taken off the table. The recipe names the terrain of an enclosing border.',
  run(plan, { enclose, terrain }) {
    if (enclose) encloseGround(plan, terrain);
    clearDeepBorder(plan);
  },
};
