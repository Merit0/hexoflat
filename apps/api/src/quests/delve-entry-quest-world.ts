import type { ProgressState, QuestRunDoc } from '@hexoflat/engine';
import { serializeWorld } from '@hexoflat/engine';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import type { DomainEvent } from '@hexoflat/engine/commands/types';
import { finishDelveEntryQuest } from '@hexoflat/engine/world/delve-entry-quest';
import { heroOf } from '@hexoflat/engine/world/world-commands';
import { projectWorldForClient } from '@hexoflat/engine/world/client-projection';
import { writeServerDocument } from '../expedition/expedition-store';
import type { Tx } from '../player/aggregate-store';
import { loadWorldDocument, worldDocumentKey } from '../world/world-documents';

export async function settleDelveQuestWorld(
  tx: Tx,
  input: {
    expeditionId: string;
    heroId: string;
    now: number;
    before: QuestRunDoc | null;
    after: QuestRunDoc | null;
    progress: ProgressState;
    inventory: InventoryState;
    events: DomainEvent[];
  },
) {
  const { expeditionId, heroId, now, before, after, progress, inventory, events } = input;
  const presence = progress.presence;
  if (!before?.delveEntry || after || !presence || presence.mapId !== before.camp?.mapId)
    return null;
  const world = await loadWorldDocument(tx, { expeditionId, heroId, mapId: presence.mapId, now });
  if (!world) return null;
  world.heroCoordinates = { ...presence.coordinates };
  const hero = heroOf({ world, progress, inventory, heroId, now });
  if (!hero) return null;
  const completed = events.some(({ type }) => type === 'QUEST_COMPLETED');
  events.push(...finishDelveEntryQuest(world, hero, before.delveEntry, completed));
  const saved = serializeWorld(world);
  await writeServerDocument(tx, expeditionId, worldDocumentKey(world.mapId), JSON.stringify(saved));
  return projectWorldForClient(saved);
}
