import { z } from 'zod';
import { cellKeySchema } from '@hexoflat/engine/boards/cell-key';
import { coordinateKey, parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { stacksToSave } from '@hexoflat/engine/world/token-layout';
import type { ServerWorld } from '@hexoflat/engine';
import { hydrateToken } from '@hexoflat/engine/world/hydrate-token';
import { savedTokenOf, savedTokenSchema } from '@hexoflat/engine/world/token-state';
import type { SavedStack } from '@hexoflat/engine/world/restore-placement';
import type { Tx } from '../player/aggregate-store';
import {
  mapIdSchema,
  readVersionedDocument,
  writeVersionedDocument,
  type VersionedDocument,
} from './versioned-documents';

const croupierSchema = z.strictObject({
  format: z.literal('croupier-v1'),
  nextTokenSerial: z.number().int().min(1),
});
const CROUPIER: VersionedDocument<z.infer<typeof croupierSchema>> = {
  key: 'srv-croupier',
  format: 'croupier-v1',
  schema: croupierSchema,
};
const placementSchema = z.strictObject({
  format: z.literal('placement-v1'),
  boards: z.record(mapIdSchema, z.record(cellKeySchema, z.array(savedTokenSchema).min(1))),
});
type PlacementDocument = z.infer<typeof placementSchema>;
const PLACEMENT: VersionedDocument<PlacementDocument> = {
  key: 'srv-placement',
  format: 'placement-v1',
  schema: placementSchema,
};

async function readPlacement(tx: Tx, expeditionId: string): Promise<PlacementDocument> {
  const saved = await readVersionedDocument(tx, expeditionId, PLACEMENT);
  return saved ?? { format: PLACEMENT.format, boards: {} };
}

export async function readTokenSerial(tx: Tx, expeditionId: string): Promise<number> {
  return (await readVersionedDocument(tx, expeditionId, CROUPIER))?.nextTokenSerial ?? 1;
}

export function writeTokenSerial(tx: Tx, expeditionId: string, nextTokenSerial: number) {
  const { format } = CROUPIER;
  return writeVersionedDocument(tx, expeditionId, CROUPIER, { format, nextTokenSerial });
}

export async function readSavedStacks(
  tx: Tx,
  expeditionId: string,
  mapId: string,
): Promise<SavedStack[]> {
  const { boards } = await readPlacement(tx, expeditionId);
  return Object.entries(boards[mapId] ?? {}).map(([key, stack]) => ({
    at: parseCoordinateKey(key),
    tokens: stack.map(hydrateToken),
  }));
}

export async function writeSavedStacks(
  tx: Tx,
  expeditionId: string,
  world: Pick<ServerWorld, 'map' | 'locationKey'>,
): Promise<void> {
  const { map } = world;
  const stacks = Object.fromEntries(
    stacksToSave(world).map(({ at, tokens }) => [coordinateKey(at), tokens.map(savedTokenOf)]),
  );
  const placement = await readPlacement(tx, expeditionId);
  const empty = !Object.keys(stacks).length;
  if (empty && !(map.id in placement.boards)) return;
  if (empty) delete placement.boards[map.id];
  else placement.boards[map.id] = stacks;
  await writeVersionedDocument(tx, expeditionId, PLACEMENT, placement);
}

export async function deleteSavedStacks(
  tx: Tx,
  expeditionId: string,
  mapIds: readonly string[],
): Promise<void> {
  const placement = await readPlacement(tx, expeditionId);
  const saved = mapIds.filter((mapId) => mapId in placement.boards);
  if (!saved.length) return;
  for (const mapId of saved) delete placement.boards[mapId];
  await writeVersionedDocument(tx, expeditionId, PLACEMENT, placement);
}
