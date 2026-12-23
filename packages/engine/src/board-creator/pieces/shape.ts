import { z } from 'zod';
import type { IHexCoordinates } from '../../map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors, parseCoordinateKey } from '../../utils/hex-utils';
import type { BoardPlan, BoardRegion, CellPiece } from '../board-plan';
import { isOpenGround } from '../piece-utils';

const ShapeParams = z.object({
  kind: z.literal('shape'),
  minRegions: z.number().int().min(1).default(1),
  minRegionHexes: z.number().int().min(1).default(19),
});

function floorComponentCount(plan: BoardPlan): number {
  const seen = new Set<string>();
  let components = 0;
  for (const [key, cell] of plan.cellMap.entries()) {
    const start = parseCoordinateKey(key);
    if (!cell.exists || seen.has(key) || !isOpenGround(plan, start)) continue;
    components += 1;
    const stack = [start];
    while (stack.length) {
      const current = stack.pop() as IHexCoordinates;
      const currentKey = coordinateKey(current);
      if (seen.has(currentKey) || !isOpenGround(plan, current)) continue;
      seen.add(currentKey);
      stack.push(...getHexNeighbors(current));
    }
  }
  return components;
}

function touchesFloorOf(plan: BoardPlan, region: BoardRegion, other: BoardRegion): boolean {
  const otherKeys = new Set(other.cells.map(coordinateKey));
  return region.cells.some((cell) =>
    getHexNeighbors(cell).some((neighbor) => otherKeys.has(coordinateKey(neighbor))),
  );
}

function linked(plan: BoardPlan, a: BoardRegion, b: BoardRegion): boolean {
  return plan.links.some(
    (link) => (link.from === a.id && link.to === b.id) || (link.from === b.id && link.to === a.id),
  );
}

function isFrameCornerClear(plan: BoardPlan): boolean {
  const { columns, rows } = plan.frame;
  return [
    { columnIndex: 0, rowIndex: 0 },
    { columnIndex: columns - 1, rowIndex: 0 },
    { columnIndex: 0, rowIndex: rows - 1 },
    { columnIndex: columns - 1, rowIndex: rows - 1 },
  ].every((corner) => !isOpenGround(plan, corner));
}

export const checkShape: CellPiece<z.infer<typeof ShapeParams>> = {
  id: 'shape',
  schema: ShapeParams,
  tableRule:
    'Count the rooms and their floor tiles; check the floor is one connected piece, rooms with no passage between them share only a wall, and the board is not a filled rectangle.',
  run(plan, params) {
    if (plan.regions.length < params.minRegions) {
      return {
        ok: false,
        code: 'TOO_FEW_REGIONS',
        reason: `only ${plan.regions.length} of ${params.minRegions} regions`,
      };
    }
    const small = plan.regions.find(
      (region) =>
        region.cells.filter((cell) => isOpenGround(plan, cell)).length < params.minRegionHexes,
    );
    if (small)
      return {
        ok: false,
        code: 'REGION_TOO_SMALL',
        reason: `region "${small.id}" is smaller than ${params.minRegionHexes}`,
      };
    if (floorComponentCount(plan) !== 1)
      return { ok: false, code: 'DISCONNECTED_FLOOR', reason: 'floor is not one connected area' };
    if (!isFrameCornerClear(plan))
      return { ok: false, code: 'OCCUPIED_CORNER', reason: 'a frame corner is floor' };

    for (const a of plan.regions) {
      for (const b of plan.regions) {
        if (a.id < b.id && !linked(plan, a, b) && touchesFloorOf(plan, a, b)) {
          return {
            ok: false,
            code: 'UNLINKED_REGIONS_TOUCH',
            reason: `unlinked regions "${a.id}" and "${b.id}" touch`,
          };
        }
      }
    }
    return { ok: true };
  },
};
