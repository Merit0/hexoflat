import { z } from 'zod';
import { objectKeysWithTag } from '../../../content/content-accessors';
import { delveRosterSchema, squadSpotSchema } from '../../../content/boards/squad-placement-schema';
import { isSquadKey } from '../../../content/squad-keys';
import { squadKeyVisionRange, squadSees } from '../../../squads/squad-vision';
import type { IHexCoordinates } from '../../../map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors, hexDistance } from '../../../utils/hex-utils';
import { parseCoordinateKey } from '../../board-cell-map';
import { isFloor, shuffled } from '../piece-utils';
import type { BoardDraft, Piece } from '../types';
import { protectedGateHexes } from '../protected-gate-hexes';
import { findEntryCoord, floorStepsFrom, openNeighbourCount } from './rules';
import { CHEST_MIN_OPEN_NEIGHBOURS } from '../../../chests/chest-room';
import type { THexobjectKey } from '../../../registry/hexobjects-registry';
import type { SeededRandom } from '../../../utils/random-seeded';

type Spot = z.infer<typeof squadSpotSchema>;

const squadSchema = z.union([
  z.string().refine(isSquadKey, { message: 'unknown squad' }),
  z.strictObject({ param: z.string().min(1), default: z.string().refine(isSquadKey) }),
]);

const SquadsParams = z.object({
  kind: z.literal('squads'),
  spacing: z.number().int().min(1).default(3),
  place: z
    .array(
      z.object({
        squad: squadSchema,
        spot: squadSpotSchema,
        region: z.string().min(1).optional(),
        minSteps: z.number().int().min(1).default(3),
        guards: z.string().min(1).optional(),
      }),
    )
    .min(1),
});
type Params = z.infer<typeof SquadsParams>;
type Placement = Params['place'][number];

function squadKeyOf({ squad }: Placement, params: Record<string, unknown>): THexobjectKey {
  const key = typeof squad === 'string' ? squad : (params[squad.param] ?? squad.default);
  if (typeof key !== 'string' || !isSquadKey(key))
    throw new Error(`OBJECTS:squads: ${JSON.stringify(squad)} names no squad`);
  return key;
}

function inRegion(draft: BoardDraft, role: string | undefined): (cell: IHexCoordinates) => boolean {
  if (!role) return () => true;
  const cells = new Set(
    draft.regions
      .filter((region) => region.role === role)
      .flatMap((region) => region.cells.map(coordinateKey)),
  );
  return (cell) => cells.has(coordinateKey(cell));
}

function floorNeighbours(draft: BoardDraft, cell: IHexCoordinates): number {
  return getHexNeighbors(cell).filter((n) => isFloor(draft, n)).length;
}

function nextToTreasure(draft: BoardDraft, cell: IHexCoordinates): boolean {
  const treasure = new Set<string>(objectKeysWithTag('treasure'));
  return getHexNeighbors(cell).some((n) => {
    const key = draft.cellMap.get(n)?.hexobject?.hexobjectKey;
    return !!key && treasure.has(key);
  });
}

function fitsSpot(draft: BoardDraft, cell: IHexCoordinates, spot: Spot): boolean {
  if (spot === 'treasure') return nextToTreasure(draft, cell);
  if (spot === 'chokepoint') return floorNeighbours(draft, cell) === 2;
  if (spot === 'dead-end') return floorNeighbours(draft, cell) === 1;
  return true;
}

function leavesChestRoom(draft: BoardDraft, cell: IHexCoordinates): boolean {
  const treasure = new Set<string>(objectKeysWithTag('treasure'));
  return getHexNeighbors(cell).every((neighbor) => {
    const key = draft.cellMap.get(neighbor)?.hexobject?.hexobjectKey;
    if (!key || !treasure.has(key)) return true;
    return openNeighbourCount(draft, neighbor, coordinateKey(cell)) >= CHEST_MIN_OPEN_NEIGHBOURS;
  });
}

function freeCells(draft: BoardDraft, steps: Map<string, number>, placement: Placement) {
  return [...draft.cellMap.entries()]
    .filter(([, cell]) => !cell.hexobject)
    .map(([key]) => parseCoordinateKey(key))
    .filter((cell) => isFloor(draft, cell))
    .filter(inRegion(draft, placement.region))
    .filter((cell) => leavesChestRoom(draft, cell))
    .filter((cell) => (steps.get(coordinateKey(cell)) ?? -1) >= placement.minSteps);
}

function pickCell(
  draft: BoardDraft,
  placement: Placement,
  candidates: IHexCoordinates[],
  steps: Map<string, number>,
  rng: SeededRandom,
): IHexCoordinates | undefined {
  const spotted = candidates.filter((cell) => fitsSpot(draft, cell, placement.spot));
  const pool = shuffled(spotted.length || placement.guards ? spotted : candidates, rng);
  if (placement.spot !== 'deep') return pool[0];
  const depth = (cell: IHexCoordinates) => steps.get(coordinateKey(cell)) ?? 0;
  return pool.reduce<IHexCoordinates | undefined>(
    (best, cell) => (!best || depth(cell) > depth(best) ? cell : best),
    undefined,
  );
}

export const objectsSquads: Piece<Params> = {
  id: 'squads',
  schema: SquadsParams,
  tableRule:
    'For each listed enemy group, put its stack on a free floor tile at least the stated number of steps from the entrance and well apart from other groups — next to the treasure, in a narrow passage, at a dead end or as deep as possible; if no such tile exists, any free tile far enough will do, but a group bound to a room never leaves that room.',
  run(draft, params, ctx) {
    const entry = findEntryCoord(draft);
    if (!entry) return;
    const steps = floorStepsFrom(draft, entry);
    const protectedHexes = ctx.recipe.stages.checks.some(({ kind }) => kind === 'zones-clear')
      ? protectedGateHexes(draft, entry)
      : [];
    const placed: IHexCoordinates[] = [];
    for (const placement of params.place) {
      const squad = squadKeyOf(placement, ctx.params);
      const range = squadKeyVisionRange(squad);
      const candidates = freeCells(draft, steps, placement).filter(
        (cell) =>
          placed.every((other) => hexDistance(other, cell) > params.spacing) &&
          !protectedHexes.some((at) => squadSees(cell, range, at)),
      );
      const cell = pickCell(draft, placement, candidates, steps, ctx.rng);
      if (!cell) {
        draft.trace.recordShortfall({
          ruleId: `squad:${squad}`,
          wanted: 1,
          placed: 0,
          reason: 'no free floor tile far enough from the entrance and other groups',
          required: true,
        });
        continue;
      }
      const previous = draft.cellMap.get(cell);
      draft.cellMap.set(cell, {
        ...previous,
        exists: true,
        hexobject: {
          hexobjectKey: squad,
          ...(placement.guards ? { overrides: { guards: placement.guards } } : {}),
        },
      });
      placed.push(cell);
      draft.trace.record(cell, {
        stage: 'objects',
        pieceId: 'squads',
        ruleId: `squad:${squad}`,
        note: squad,
      });
    }
  },
};

export const objectsSquadsV2: Piece<Params> = {
  ...objectsSquads,
  run(draft, params, ctx) {
    if (ctx.params.delveRoster === undefined) return objectsSquads.run(draft, params, ctx);
    const { spacing, place } = delveRosterSchema.parse(ctx.params.delveRoster);
    const boss = params.place.filter(
      ({ squad }) => typeof squad !== 'string' && squad.param === 'boss',
    );
    objectsSquads.run(draft, { ...params, spacing, place: [...boss, ...place] }, ctx);
  },
};
