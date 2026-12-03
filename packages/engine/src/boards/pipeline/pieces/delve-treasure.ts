import { z } from 'zod';
import { delveChanceSchema } from '../../../content/delves/delve-profile-schema';
import { delveRosterSchema } from '../../../content/boards/squad-placement-schema';
import { HexObjectFactory } from '../../../factory/hex-object-factory';
import { hexobjectKeySchema } from '../../../content/content-schema';
import { deriveStream } from '../../../utils/random-seeded';
import { parseCoordinateKey } from '../../board-cell-map';
import type { BoardDraft, Piece, PieceContext } from '../types';
import { chanceHolds, objectsRules } from './rules';
import { objectsSquads } from './squads';

const paramsSchema = z.strictObject({
  kind: z.literal('delve-treasure'),
  chest: hexobjectKeySchema,
});
type TreasureParams = z.infer<typeof paramsSchema>;
const chancesSchema = z.object({
  chestChance: delveChanceSchema.default('1/2'),
  guardedChestChance: delveChanceSchema.default('1/2'),
});
function placeTreasure(
  draft: BoardDraft,
  params: TreasureParams,
  ctx: PieceContext,
  canGuard: boolean,
): string | undefined {
  const { chestChance, guardedChestChance } = chancesSchema.parse(ctx.params);
  const seed = ctx.sourceSeed ?? ctx.seed;
  const chest = chanceHolds(chestChance, deriveStream(seed, 'delve-chest'));
  const guarded =
    chest && canGuard && chanceHolds(guardedChestChance, deriveStream(seed, 'delve-chest-guards'));
  if (chest) {
    objectsRules.run(
      draft,
      {
        kind: 'rules',
        rules: [
          {
            id: 'treasure',
            pick: params.chest,
            count: 1,
            where: { region: 'deep', steps: [1, 17], freeAround: guarded ? 4 : 3 },
            required: true,
          },
        ],
      },
      ctx,
    );
  }
  const found = [...draft.cellMap.entries()].find(
    ([, cell]) => cell.hexobject?.hexobjectKey === params.chest,
  );
  const guards =
    guarded && found
      ? HexObjectFactory.create(params.chest, parseCoordinateKey(found[0])).id
      : undefined;
  const descent = guards && draft.descent ? draft.cellMap.get(draft.descent) : undefined;
  if (draft.descent && descent?.hexobject)
    draft.cellMap.set(draft.descent, {
      ...descent,
      hexobject: { ...descent.hexobject, overrides: { isLocked: true } },
    });
  return guards;
}

function rosterOf(ctx: PieceContext) {
  if (ctx.params.delveRoster === undefined)
    throw new Error('OBJECTS:delve-treasure needs params.delveRoster');
  return delveRosterSchema.parse(ctx.params.delveRoster);
}

export const objectsDelveTreasure: Piece<TreasureParams> = {
  id: 'delve-treasure',
  schema: paramsSchema,
  tableRule:
    'Roll for a chest, then for guards, and if it is guarded put the guarding squad beside the chest and lock the way down.',
  run(draft, params, ctx) {
    const { spacing, place } = rosterOf(ctx);
    const guards = placeTreasure(
      draft,
      params,
      ctx,
      place.some(({ guardsChest }) => guardsChest),
    );
    objectsSquads.run(
      draft,
      {
        kind: 'squads',
        spacing,
        place: place.map(({ guardsChest, ...placement }) =>
          guardsChest && guards ? { ...placement, spot: 'treasure', guards } : placement,
        ),
      },
      ctx,
    );
  },
};
