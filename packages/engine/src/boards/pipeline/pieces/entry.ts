import { z } from 'zod';
import type { Piece } from '../types';
import { pickOutermost, setInWall, wallsOfRegion } from './outer-wall';

const EntryParams = z.object({ kind: z.literal('entry') });

export const gatesEntry: Piece<z.infer<typeof EntryParams>> = {
  id: 'entry',
  schema: EntryParams,
  tableRule:
    'Put the way in on the outer wall of the entry room, as a part of the border of the board and never in the middle of it, so the party steps from it straight onto open floor.',
  run(draft, _params, ctx) {
    const objectKey = draft.entryObject;
    if (!objectKey) throw new Error('GATES:entry needs recipe.entryObject');
    const region = draft.regions.find((candidate) => candidate.role === 'entry');
    if (!region) throw new Error('GATES:entry needs a region with the entry role');
    const cell = pickOutermost(draft, wallsOfRegion(draft, region), ctx.rng);
    if (!cell) throw new Error(`entry region "${region.id}" has no outer wall`);
    setInWall(draft, cell, objectKey, 'entry');
  },
};
