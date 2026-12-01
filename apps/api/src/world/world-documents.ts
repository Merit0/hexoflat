import { Logger } from '@nestjs/common';
import {
  createServerWorld,
  deserializeWorldDocument,
  serializeWorldDocument,
  staleWorldOf,
  type ServerWorld,
} from '@hexoflat/engine';
import { isSurfaceLocation } from '@hexoflat/engine/registry/location-key';
import { openDelveAt, type DelvesState } from '@hexoflat/engine/delves/delve-record';
import { ensureDelveEntryPuzzle } from '@hexoflat/engine/world/delve-entry-puzzle';
import { rebuildOutdatedDrawing } from '@hexoflat/engine/world/refresh-static-drawing';
import {
  expeditionSeed,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import type { Tx } from '../player/aggregate-store';

const logger = new Logger('WorldDocuments');

export const worldDocumentKey = (mapId: string) => `srv-world:${mapId}`;

export function isStaleWorldDocument(raw: string): boolean {
  return staleWorldOf(JSON.parse(raw)) !== null;
}

export async function saveWorldDocument(tx: Tx, expeditionId: string, world: ServerWorld) {
  await writeServerDocument(
    tx,
    expeditionId,
    worldDocumentKey(world.mapId),
    JSON.stringify(serializeWorldDocument(world)),
  );
}

export async function loadWorldDocument(
  tx: Tx,
  input: { expeditionId: string; heroId: string; mapId: string; now: number; delves?: DelvesState },
): Promise<ServerWorld | null> {
  const raw = await readServerDocument(tx, input.expeditionId, worldDocumentKey(input.mapId));
  if (!raw) return null;
  const parsed: unknown = JSON.parse(raw);
  const stale = staleWorldOf(parsed);
  if (!stale) {
    const world = deserializeWorldDocument(parsed, {
      now: input.now,
      warn: (message) => logger.warn(message),
    });
    const redrawn = rebuildOutdatedDrawing(world, input.heroId);
    if (redrawn) {
      logger.warn(`World ${world.mapId} (${world.locationKey}) rebuilt from a newer drawing`);
      await saveWorldDocument(tx, input.expeditionId, redrawn);
      return redrawn;
    }
    const record = openDelveAt(input.delves, world.mapId);
    if (record && ensureDelveEntryPuzzle(world, record)) {
      await saveWorldDocument(tx, input.expeditionId, world);
    }
    return world;
  }
  if (!isSurfaceLocation(stale.locationKey)) {
    logger.warn(`Stale delve level ${stale.mapId} is lost`);
    return null;
  }
  logger.warn(
    `Stale world ${stale.mapId} (${stale.locationKey}, content version ${String(stale.found)}) replaced by a fresh map`,
  );
  const fresh = createServerWorld(
    stale.locationKey,
    stale.mapId,
    await expeditionSeed(tx, input.expeditionId),
    input.heroId,
  );
  await saveWorldDocument(tx, input.expeditionId, fresh);
  return fresh;
}
