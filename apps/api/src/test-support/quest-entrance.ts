import { serializeWorldDocument } from '@hexoflat/engine';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { isTerrainPassable } from '@hexoflat/engine/boards/terrain';
import { ensureExpedition, writeServerDocument } from '../expedition/expedition-store';
import { envelope, type TestKit } from '../player/player-test-kit';
import type { WorldService } from '../world/world.service';
import { loadWorldDocument } from '../world/world-documents';
import { readWorldIndex } from '../world/world-index';
import { teleportHero } from '@hexoflat/engine/world/hero-presence-test-setup';
import { tokenIdOn } from '@hexoflat/engine/world/token-commands';

export async function arriveAtQuestEntrance(
  kit: TestKit,
  world: WorldService,
  userId: string,
  heroId: string,
  adjacent = true,
  questId = 'seeker-1',
) {
  await world.ensure(userId, heroId, 'camping');
  await world.ensure(userId, heroId, 'silesia');
  const expeditionId = await ensureExpedition(kit.db, userId, heroId);
  const mapId = (await readWorldIndex(kit.db, expeditionId)).surface.silesia!;
  const held = (await kit.db.transaction((tx) =>
    loadWorldDocument(tx, { expeditionId, heroId, mapId, now: Date.now(), presence: null }),
  ))!;
  const marker = held.map.tiles.find(
    (tile) => tokenIdOn(held.map, tile) === held.questEntrances?.[questId],
  )!;
  const stand = getHexNeighbors(marker.coordinates).find((hex) =>
    held.map.tiles.some(
      (tile) =>
        coordinateKey(tile.coordinates) === coordinateKey(hex) &&
        tokenIdOn(held.map, tile) === null &&
        isTerrainPassable(tile.terrain),
    ),
  );
  teleportHero(held, adjacent ? stand! : marker.coordinates);
  marker.isRevealed = true;
  await kit.db.transaction((tx) =>
    writeServerDocument(
      tx,
      expeditionId,
      `srv-world:${held.mapId}`,
      JSON.stringify(serializeWorldDocument(held)),
    ),
  );
  const current = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
  const command = envelope(
    heroId,
    'ARRIVE',
    { locationKey: 'silesia', mapId: held.mapId, coordinates: held.heroCoordinates },
    current.revision,
    { aggregate: 'progress' },
  );
  delete (command.command.payload as { revision?: number }).revision;
  const result = await kit.service.execute(userId, command);
  if (result.result !== 'applied') throw new Error('Quest entrance fixture failed');
}
