import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { projectWorldForClient } from '@hexoflat/engine/world/client-projection';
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

    async function expectSameBytes(player: Player, key: LocationKey) {
      const first = await servedBytes(player, key);
      const { mapId } = JSON.parse(first) as { mapId: string };
      const held = deserializeWorld(await storedDocument(player, mapId), Date.now());
      expect(JSON.stringify(projectWorldForClient(serializeWorld(held), boardView()))).toBe(first);
      expect(await servedBytes(player, key)).toBe(first);
      await rewrite(player, mapId, JSON.parse(JSON.stringify(serializeWorldDocument(held))));
      expect(await servedBytes(player, key)).toBe(first);
    }

    it.each(['camping', 'silesia', 'silesia-south'] as const)(
      'REQ-TS-03 static board %s: served, read back and written again, the same bytes',
      async (key) => {
        await expectSameBytes(await newHero(), key);
      },
    );

    it.skip('REQ-TS-03 a delve level in the board-field format: the same bytes after a reload', async () => {
      const player = await newHero();
      await placeHeroIn(world, player.userId, player.heroId, SOUTH_GATE.location);
      const surface = deserializeWorld(
        await storedDocument(
          player,
          (JSON.parse(await servedBytes(player, 'silesia-south')) as { mapId: string }).mapId,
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
      const { mapId } = JSON.parse(await servedBytes(player, 'cave')) as { mapId: string };
      expect(await storedDocument(player, mapId)).toMatchObject({ format: 'board-cells' });
      await expectSameBytes(player, 'cave');
    });
  },
);
