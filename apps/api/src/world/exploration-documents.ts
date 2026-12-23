import { z } from 'zod';
import type { ServerWorld } from '@hexoflat/engine';
import { cellKeySchema } from '@hexoflat/engine/boards/cell-key';
import { explorerOf } from '@hexoflat/engine/world/game-boards';
import type { Tx } from '../player/aggregate-store';
import {
  mapIdSchema,
  readVersionedDocument,
  writeVersionedDocument,
  type VersionedDocument,
} from './versioned-documents';

const explorationSchema = z.strictObject({
  format: z.literal('exploration-v1'),
  boards: z.record(mapIdSchema, z.array(cellKeySchema).min(1)),
});
type ExplorationDocument = z.infer<typeof explorationSchema>;
const EXPLORATION: VersionedDocument<ExplorationDocument> = {
  key: 'srv-exploration',
  format: 'exploration-v1',
  schema: explorationSchema,
};

async function readExploration(tx: Tx, expeditionId: string): Promise<ExplorationDocument> {
  const saved = await readVersionedDocument(tx, expeditionId, EXPLORATION);
  return saved ?? { format: EXPLORATION.format, boards: {} };
}

export async function readExploredKeys(
  tx: Tx,
  expeditionId: string,
  mapId: string,
): Promise<readonly string[]> {
  return (await readExploration(tx, expeditionId)).boards[mapId] ?? [];
}

export async function writeExploredKeys(
  tx: Tx,
  expeditionId: string,
  { map }: Pick<ServerWorld, 'map'>,
): Promise<void> {
  const explored = explorerOf(map).exploredKeys();
  if (!explored.length) return;
  const { format, boards } = await readExploration(tx, expeditionId);
  await writeVersionedDocument(tx, expeditionId, EXPLORATION, {
    format,
    boards: { ...boards, [map.id]: explored },
  });
}

export async function deleteExploredKeys(
  tx: Tx,
  expeditionId: string,
  mapIds: readonly string[],
): Promise<void> {
  const { format, boards } = await readExploration(tx, expeditionId);
  const kept = Object.entries(boards).filter(([mapId]) => !mapIds.includes(mapId));
  if (kept.length === Object.keys(boards).length) return;
  await writeVersionedDocument(tx, expeditionId, EXPLORATION, {
    format,
    boards: Object.fromEntries(kept),
  });
}
