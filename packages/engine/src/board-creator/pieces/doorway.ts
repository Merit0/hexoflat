import { z } from 'zod';
import type { IHexCoordinates } from '../../map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors, parseCoordinateKey } from '../../utils/hex-utils';
import { GROUND_CELL } from '../board-cell-map';
import type { BoardPlan, CellPiece } from '../board-plan';
import { intBetween, isOpenGround } from '../piece-utils';

const DoorwayParams = z.object({
  kind: z.literal('doorway'),
  role: z.string().min(1).default('entry'),
});

function emptyCellsOutside({ frame, cellMap }: BoardPlan): Set<string> {
  const isAround = ({ columnIndex, rowIndex }: IHexCoordinates) =>
    columnIndex >= -1 && rowIndex >= -1 && columnIndex <= frame.columns && rowIndex <= frame.rows;
  const outside = new Set<string>();
  const queue: IHexCoordinates[] = [{ columnIndex: -1, rowIndex: -1 }];
  for (const at of queue) {
    const key = coordinateKey(at);
    if (outside.has(key) || !isAround(at) || cellMap.get(at)?.exists) continue;
    outside.add(key);
    queue.push(...getHexNeighbors(at));
  }
  return outside;
}

function outerWallOf(plan: BoardPlan, role: string): IHexCoordinates[] {
  const room = new Set(
    plan.regions
      .filter((region) => region.role === role)
      .flatMap(({ cells }) => cells.map(coordinateKey)),
  );
  const outside = emptyCellsOutside(plan);
  return [...plan.border].map(parseCoordinateKey).filter((at) => {
    const around = getHexNeighbors(at);
    const floor = around.filter((near) => isOpenGround(plan, near));
    return (
      floor.length > 0 &&
      floor.every((near) => room.has(coordinateKey(near))) &&
      around.some((near) => outside.has(coordinateKey(near)))
    );
  });
}

export const gatesDoorway: CellPiece<z.infer<typeof DoorwayParams>> = {
  id: 'doorway',
  schema: DoorwayParams,
  tableRule:
    'Replace one border hex of the outer wall of the entry room with a floor hex: it touches the floor of that room only, and it is the place of the way out.',
  run(plan, { role }, { rng }) {
    const wall = outerWallOf(plan, role);
    const doorway = wall.at(intBetween(0, wall.length - 1, rng));
    if (!doorway)
      return {
        ok: false,
        code: 'REQUIRED_RULE_SHORT',
        reason: `no room "${role}" has a free outer wall for a doorway`,
      };
    plan.cellMap.set(doorway, GROUND_CELL);
    plan.border.delete(coordinateKey(doorway));
    plan.doorway = doorway;
    plan.trace.record(doorway, { stage: 'gates', pieceId: 'doorway' });
  },
};
