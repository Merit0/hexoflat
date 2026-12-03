import { z } from 'zod';
import { hexobjectKeySchema } from '../../../content/content-schema';
import type { IHexCoordinates } from '../../../map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors } from '../../../utils/hex-utils';
import { isFloor } from '../piece-utils';
import type { BoardDraft, BoardRegion, Piece } from '../types';
import { pickOutermost, setInWall, wallsOfRegion } from './outer-wall';

const DescentParams = z.object({
  kind: z.literal('descent'),
  hexobject: hexobjectKeySchema,
  hidden: z.boolean().optional(),
});

function wallsOnlyOf(draft: BoardDraft, region: BoardRegion): IHexCoordinates[] {
  const own = new Set(region.cells.map(coordinateKey));
  return wallsOfRegion(draft, region).filter((wall) =>
    getHexNeighbors(wall).every((n) => !isFloor(draft, n) || own.has(coordinateKey(n))),
  );
}

export const gatesDescent: Piece<z.infer<typeof DescentParams>> = {
  id: 'descent',
  schema: DescentParams,
  tableRule:
    'Put the way onward on the outer wall of one of the rooms farthest from the way in, where only that room touches it.',
  run(draft, params, ctx) {
    const walls = draft.regions
      .filter(({ role }) => role === 'deep')
      .flatMap((region) => wallsOnlyOf(draft, region));
    const cell = walls.length ? pickOutermost(draft, walls, ctx.rng) : undefined;
    if (cell) {
      if (params.hidden && !draft.wallObject)
        throw new Error('GATES:descent hidden needs the wall object of the bounds stage');
      setInWall(
        draft,
        cell,
        params.hexobject,
        'descent',
        params.hidden ? draft.wallObject : undefined,
      );
      draft.descent = cell;
      return;
    }
    draft.trace.recordShortfall({
      ruleId: 'descent',
      wanted: 1,
      placed: 0,
      reason: 'no deep room has an outer wall that only this room touches',
      required: true,
    });
  },
};
