import { readWorldIndex } from './world-index';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import {
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import { serializeWorldDocument } from '@hexoflat/engine';
import { placeHeroIn, readStoredWorld } from './world-test-support';
import { clientWorld, WorldService } from './world.service';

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
      const held = await readStoredWorld(kit.db, player.expeditionId, mapId);
      const { progress, inventory } = (await kit.service.snapshot(player.userId, player.heroId))
        .aggregates;
      const mover = {
        progress: progress!.state as ProgressState,
        inventory: inventory!.state as InventoryState,
      };
      const projected = clientWorld(held, mover);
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

    it('REQ-TS-03 a generated board has the same projection after a reload', async () => {
      const player = await newHero();
      await placeHeroIn(world, player.userId, player.heroId, 'cave');
      const { boardId } = (await world.snapshot(player.userId, player.heroId)) as {
        boardId: string;
      };

      expect(await storedDocument(player, boardId)).toMatchObject({ format: 'board-cells-v5' });
      await expectSameBytes(player, 'cave', boardId);
    });
  },
);
