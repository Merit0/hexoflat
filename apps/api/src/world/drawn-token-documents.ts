import { z } from 'zod';
import type { ServerWorld } from '@hexoflat/engine';
import {
  drawnTokenChangesSchema,
  type DrawnTokenChange,
} from '@hexoflat/engine/world/drawn-token-changes';
import { isDrawnTokenIdOf } from '@hexoflat/engine/world/token-ids';
import { drawnChangesToSave } from '@hexoflat/engine/world/token-layout';
import type { Tx } from '../player/aggregate-store';
import {
  mapIdSchema,
  readVersionedDocument,
  writeVersionedDocument,
  type VersionedDocument,
} from './versioned-documents';

const drawnTokensSchema = z.strictObject({
  format: z.literal('drawn-tokens-v1'),
  boards: z.record(mapIdSchema, drawnTokenChangesSchema.min(1)).superRefine((boards, ctx) => {
    for (const [mapId, changes] of Object.entries(boards))
      for (const { id } of changes)
        if (!isDrawnTokenIdOf(mapId, id))
          ctx.addIssue({ code: 'custom', message: `${id} is no drawn token of board ${mapId}` });
  }),
});
type DrawnTokensDocument = z.infer<typeof drawnTokensSchema>;
const DRAWN_TOKENS: VersionedDocument<DrawnTokensDocument> = {
  key: 'srv-drawn-tokens',
  format: 'drawn-tokens-v1',
  schema: drawnTokensSchema,
};

async function readDrawnTokens(tx: Tx, expeditionId: string): Promise<DrawnTokensDocument> {
  const saved = await readVersionedDocument(tx, expeditionId, DRAWN_TOKENS);
  return saved ?? { format: DRAWN_TOKENS.format, boards: {} };
}

export async function readDrawnChanges(
  tx: Tx,
  expeditionId: string,
  mapId: string,
): Promise<readonly DrawnTokenChange[]> {
  return (await readDrawnTokens(tx, expeditionId)).boards[mapId] ?? [];
}

export async function writeDrawnChanges(
  tx: Tx,
  expeditionId: string,
  { map }: Pick<ServerWorld, 'map'>,
): Promise<void> {
  const changes = drawnChangesToSave(map);
  if (!changes) return;
  const document = await readDrawnTokens(tx, expeditionId);
  if (JSON.stringify(document.boards[map.id] ?? []) === JSON.stringify(changes)) return;
  if (changes.length) document.boards[map.id] = changes;
  else delete document.boards[map.id];
  await writeVersionedDocument(tx, expeditionId, DRAWN_TOKENS, document);
}

export async function deleteDrawnChanges(
  tx: Tx,
  expeditionId: string,
  mapIds: readonly string[],
): Promise<void> {
  const document = await readDrawnTokens(tx, expeditionId);
  const saved = mapIds.filter((mapId) => mapId in document.boards);
  if (!saved.length) return;
  for (const mapId of saved) delete document.boards[mapId];
  await writeVersionedDocument(tx, expeditionId, DRAWN_TOKENS, document);
}
