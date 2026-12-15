import type { QuestBoardContext } from '@hexoflat/engine/quests/quest-board';
import { LOCATION_KEYS, isSurfaceLocation } from '@hexoflat/engine/registry/location-key';
import { locationDropContext } from '@hexoflat/engine/registry/location-drop-context';
import { dropContextSchema } from '@hexoflat/engine/tokens/drop-context';
import { SaveDocumentInvalidError } from '@hexoflat/engine/world/save-document-error';
import type { LoadedAggregate, Tx } from '../player/aggregate-store';
import { readStoredWorldHeader } from '../world/world-documents';
import { readWorldIndex } from '../world/world-index';

/** The authored destinations are reachable from camp. Prefer the tier of a held world. */
export async function questBoardContext(
  tx: Tx,
  expeditionId: string,
  progress: LoadedAggregate<'progress'>,
): Promise<QuestBoardContext> {
  const { rngSeed } = progress.serverState;
  if (!rngSeed) throw new Error('Progress has no rngSeed');
  const { surface } = await readWorldIndex(tx, expeditionId);
  const dropContexts = await Promise.all(
    LOCATION_KEYS.map(async (key) => {
      const mapId = isSurfaceLocation(key) ? surface[key] : undefined;
      const held = mapId ? await readStoredWorldHeader(tx, expeditionId, mapId) : null;
      if (held && !held.stale) {
        const saved = dropContextSchema.safeParse(held.document.dropContext);
        if (!saved.success) throw new SaveDocumentInvalidError('world drop context', saved.error);
        return [key, saved.data] as const;
      }
      return [key, locationDropContext(key)] as const;
    }),
  );
  return { rngSeed, locationDropContexts: Object.fromEntries(dropContexts) };
}
