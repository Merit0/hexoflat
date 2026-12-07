import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import type * as Catalogue from '@hexoflat/engine/content/boards/board-catalogue';
import type * as ContentMap from '@hexoflat/engine/content/content-map';
import type { TestKit } from '../player/player-test-kit';
import type { WorldService } from './world.service';

const CATALOGUE = '@hexoflat/engine/content/boards/board-catalogue';
const CONTENT_MAP = '@hexoflat/engine/content/content-map';

describe.skipIf(!inject('dbAvailable'))(
  'REQ-TOK-01 a token type from content data only leads to the Heaven fixture board (real Postgres)',
  () => {
    let kit: TestKit;
    let world: WorldService;
    let fixtures: typeof import('@hexoflat/engine/content/boards/transition-fixtures');
    let tokens: typeof import('@hexoflat/engine/content/boards/token-type-fixtures');
    let support: typeof import('./world-test-support');
    let store: typeof import('../expedition/expedition-store');

    beforeAll(async () => {
      vi.resetModules();
      vi.doMock(CONTENT_MAP, async (importOriginal) => {
        const original = await importOriginal<typeof ContentMap>();
        const { contentWithFixtureToken } =
          await import('@hexoflat/engine/content/boards/token-type-fixtures');
        return { ...original, CONTENT: contentWithFixtureToken(original.CONTENT) };
      });
      vi.doMock(CATALOGUE, async (importOriginal) => {
        const original = await importOriginal<typeof Catalogue>();
        const { withTokenTypeFixture } =
          await import('@hexoflat/engine/content/boards/token-type-fixtures');
        return {
          ...original,
          BOARD_CATALOGUE: withTokenTypeFixture(original.BOARD_CATALOGUE, original),
        };
      });
      fixtures = await import('@hexoflat/engine/content/boards/transition-fixtures');
      tokens = await import('@hexoflat/engine/content/boards/token-type-fixtures');
      support = await import('./world-test-support');
      store = await import('../expedition/expedition-store');
      const { createTestKit } = await import('../player/player-test-kit');
      const { WorldService: Service } = await import('./world.service');
      kit = createTestKit();
      world = new Service(kit.db, kit.heroes);
    });

    afterAll(async () => {
      await kit.close();
      vi.doUnmock(CONTENT_MAP);
      vi.doUnmock(CATALOGUE);
      vi.resetModules();
    });

    async function send(userId: string, heroId: string, type: string, payload: object) {
      const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
      return world.execute(userId, {
        commandId: randomUUID(),
        heroId,
        aggregate: 'progress',
        expectedRevision: progress.revision,
        command: {
          type,
          payload: { heroId, ...support.onHeldMap(type, { ...payload }, progress.state) },
        },
      });
    }

    async function presence(userId: string, heroId: string) {
      const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
      return (
        progress.state as {
          presence: {
            locationKey: string;
            mapId: string;
            coordinates: { columnIndex: number; rowIndex: number };
          };
        }
      ).presence;
    }

    async function campBesideFixtureGate() {
      const { userId, heroId } = await kit.newPlayer();
      await support.placeHeroIn(world, userId, heroId, 'camping');
      const entered = await send(userId, heroId, 'WORLD_ENTER', { locationKey: 'camping' });
      const expeditionId = await store.ensureExpedition(kit.db, userId, heroId);
      const { mapId } = await presence(userId, heroId);
      const raw = await store.readServerDocument(kit.db, expeditionId, `srv-world:${mapId}`);
      const camp = support.deserializeWorld(JSON.parse(raw!), 0);
      const gate = fixtures.FIXTURE_GATE_AT;
      camp.heroCoordinates = { columnIndex: gate.columnIndex - 1, rowIndex: gate.rowIndex };
      await kit.db.transaction((tx) =>
        store.writeServerDocument(
          tx,
          expeditionId,
          `srv-world:${mapId}`,
          JSON.stringify(support.serializeWorldDocument(camp)),
        ),
      );
      return { userId, heroId, expeditionId, entered };
    }

    it('REQ-TOK-01 the camp holds the fixture type, the hero enters it and lands on the arrival marker', async () => {
      const { userId, heroId } = await campBesideFixtureGate();
      const camp = (await world.ensure(userId, heroId, 'camping')) as {
        map: {
          tiles: { coordinates: { columnIndex: number; rowIndex: number }; hexobject?: unknown }[];
        };
      };
      const gate = fixtures.FIXTURE_GATE_AT;
      const placed = camp.map.tiles.find(
        ({ coordinates }) =>
          coordinates.columnIndex === gate.columnIndex && coordinates.rowIndex === gate.rowIndex,
      );
      expect(placed?.hexobject).toMatchObject({
        hexobjectKey: tokens.FIXTURE_TOKEN_KEY,
        spritePath: tokens.FIXTURE_TOKEN_SPRITE,
      });

      const travelled = await send(userId, heroId, 'WORLD_TRAVEL', {
        via: { kind: 'gate', coordinates: gate },
      });
      expect(travelled).toMatchObject({ result: 'applied' });
      expect(travelled.travel?.locationKey).toBe(fixtures.FIXTURE_BOARD);
      const held = await presence(userId, heroId);
      expect(held.locationKey).toBe(fixtures.FIXTURE_BOARD);
      expect(held.coordinates).toEqual(fixtures.FIXTURE_ARRIVAL);
    });
  },
);
