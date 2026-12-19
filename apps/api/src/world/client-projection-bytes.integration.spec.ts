import { readWorldIndex } from './world-index';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { projectWorldSnapshot } from '@hexoflat/engine/world/client-projection';
import { clientWorldSnapshotSchema } from '@hexoflat/engine/world/server-world';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { worldReachOf } from '@hexoflat/engine/world/world-walk';
import { serializeWorld } from '@hexoflat/engine/world/server-world';
import { boardView } from '../common/e2e-fixtures';
import {
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import {
  deserializeWorld,
  onHeldMap,
  placeHeroIn,
  serializeWorldDocument,
  storeHeroOn,
} from './world-test-support';
import { WorldService } from './world.service';
import { tokenAtHex } from '@hexoflat/engine/world/token-commands';

type Hex = { columnIndex: number; rowIndex: number };
const SOUTH_GATE = { location: 'silesia-south', hex: { columnIndex: 11, rowIndex: 3 } };

describe.skipIf(!inject('dbAvailable'))(
  'REQ-TS-03 the client projection keeps its bytes through the saved board document (real Postgres)',
  () => {
    let kit: TestKit;
    let world: WorldService;

    beforeAll(() => {
      kit = createTestKit();
      world = new WorldService(kit.db, kit.heroes);
    });
    afterAll(async () => {
      await kit.close();
    });

    async function newHero() {
      const { userId, heroId } = await kit.newPlayer();
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      return { userId, heroId, expeditionId };
    }
    type Player = Awaited<ReturnType<typeof newHero>>;

    async function send(player: Player, type: string, payload: Record<string, unknown>) {
      const { userId, heroId } = player;
      const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
      return world.execute(userId, {
        commandId: randomUUID(),
        heroId,
        aggregate: 'progress',
        expectedRevision: progress.revision,
        command: { type, payload: { heroId, ...onHeldMap(type, payload, progress.state) } },
      });
    }

    async function storedDocument({ expeditionId }: Player, mapId: string): Promise<unknown> {
      return JSON.parse((await readServerDocument(kit.db, expeditionId, `srv-world:${mapId}`))!);
    }

    async function rewrite({ expeditionId }: Player, mapId: string, document: unknown) {
      await kit.db.transaction((tx) =>
        writeServerDocument(tx, expeditionId, `srv-world:${mapId}`, JSON.stringify(document)),
      );
    }

    async function servedBytes(player: Player, key: LocationKey): Promise<string> {
      return JSON.stringify(await world.ensure(player.userId, player.heroId, key));
    }

    async function expectSameBytes(player: Player, key: LocationKey, mapId: string) {
      const first = await servedBytes(player, key);
      const held = deserializeWorld(await storedDocument(player, mapId), Date.now());
      const { progress, inventory } = (await kit.service.snapshot(player.userId, player.heroId))
        .aggregates;
      const mover = {
        progress: progress!.state as ProgressState,
        inventory: inventory!.state as InventoryState,
      };
      const reach = mover.progress.presence?.mapId === held.mapId ? worldReachOf(held, mover) : [];
      const projected = clientWorldSnapshotSchema.parse(
        projectWorldSnapshot(serializeWorld(held), boardView(), reach),
      );
      expect(JSON.stringify(projected)).toBe(first);
      expect(await servedBytes(player, key)).toBe(first);
      await rewrite(player, mapId, JSON.parse(JSON.stringify(serializeWorldDocument(held))));
      expect(await servedBytes(player, key)).toBe(first);
    }

    it.each(['camping', 'silesia', 'silesia-south'] as const)(
      'REQ-TS-03 static board %s: served, read back and written again, the same bytes',
      async (key) => {
        const player = await newHero();
        await world.ensure(player.userId, player.heroId, key);
        const mapId = (await readWorldIndex(kit.db, player.expeditionId)).surface[key]!;
        await expectSameBytes(player, key, mapId);
      },
    );

    it.skip('REQ-TS-03 a delve level in the board-field format: the same bytes after a reload', async () => {
      const player = await newHero();
      await placeHeroIn(world, player.userId, player.heroId, SOUTH_GATE.location);
      const surface = deserializeWorld(
        await storedDocument(
          player,
          (await readWorldIndex(kit.db, player.expeditionId)).surface['silesia-south']!,
        ),
        0,
      );
      const tileAt = (hex: Hex) =>
        surface.map.tiles.find(
          ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(hex),
        );
      const stand = getHexNeighbors(SOUTH_GATE.hex).find(
        (hex) => tileAt(hex)?.terrain === 'ground' && !tokenAtHex(surface.map, hex),
      )!;
      tileAt(SOUTH_GATE.hex)!.isRevealed = true;
      await storeHeroOn(kit.db, player, surface, stand);
      await placeHeroIn(world, player.userId, player.heroId, SOUTH_GATE.location);
      const entered = await send(player, 'WORLD_TRAVEL', {
        via: { kind: 'gate', coordinates: SOUTH_GATE.hex },
      });
      expect(entered.result).toBe('applied');
      const { mapId } = entered.hero!;
      expect(await storedDocument(player, mapId)).toMatchObject({ format: 'board-cells' });
      await expectSameBytes(player, 'cave', mapId);
    });
  },
);
