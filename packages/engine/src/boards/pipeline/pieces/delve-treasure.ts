import { z } from 'zod';
import { delveChanceSchema } from '../../../content/delves/delve-profile-schema';
import { delveRosterSchema } from '../../../content/boards/squad-placement-schema';
import { HexObjectFactory } from '../../../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../../../registry/hexobjects-registry';
import { deriveStream } from '../../../utils/random-seeded';
import { parseCoordinateKey } from '../../board-cell-map';
import type { BoardDraft, Piece, PieceContext } from '../types';
import { chanceHolds, objectsRules } from './rules';
import { objectsSquads } from './squads';

const paramsSchema = z.strictObject({ kind: z.literal('delve-treasure') });
const chancesSchema = z.object({
  chestChance: delveChanceSchema.default('1/2'),
  guardedChestChance: delveChanceSchema.default('1/2'),
});
const { CHEST, DELVE_DESCENT, LONE_SKELETON, SKELETON_PACK } = HEXOBJECT_KEYS;

function placeTreasure(
  draft: BoardDraft,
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
            pick: CHEST,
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
    ([, cell]) => cell.hexobject?.hexobjectKey === CHEST,
  );
  const guards =
    guarded && found ? HexObjectFactory.create(CHEST, parseCoordinateKey(found[0])).id : undefined;
  if (guards) {
    for (const [key, cell] of draft.cellMap.entries()) {
      if (cell.hexobject?.hexobjectKey === DELVE_DESCENT)
        draft.cellMap.set(parseCoordinateKey(key), {
          ...cell,
          hexobject: { ...cell.hexobject, overrides: { isLocked: true } },
        });
    }
  }
  return guards;
}

export const objectsDelveTreasure: Piece<z.infer<typeof paramsSchema>> = {
  id: 'delve-treasure',
  schema: paramsSchema,
  tableRule:
    'Roll for a chest, then for guards, and if it is guarded put a squad beside the chest and lock the way down.',
  run(draft, _params, ctx) {
    const guards = placeTreasure(draft, ctx, true);
    objectsSquads.run(
      draft,
      {
        kind: 'squads',
        spacing: 3,
        place: [
          { squad: SKELETON_PACK, spot: guards ? 'treasure' : 'deep', minSteps: 3, guards },
          { squad: LONE_SKELETON, spot: 'dead-end', minSteps: 3 },
        ],
      },
      ctx,
    );
  },
};

export const objectsDelveTreasureV2: Piece<z.infer<typeof paramsSchema>> = {
  ...objectsDelveTreasure,
  run(draft, params, ctx) {
    if (ctx.params.delveRoster === undefined) return objectsDelveTreasure.run(draft, params, ctx);
    const { spacing, place } = delveRosterSchema.parse(ctx.params.delveRoster);
    const guards = placeTreasure(
      draft,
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
