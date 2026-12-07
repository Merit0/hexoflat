import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import type * as Catalogue from '@hexoflat/engine/content/boards/board-catalogue';
import type { TestKit } from '../player/player-test-kit';
import type { WorldService } from './world.service';

const CATALOGUE = '@hexoflat/engine/content/boards/board-catalogue';

describe.skipIf(!inject('dbAvailable'))(
  'REQ-TR-02 a fixture gate leads to a fixture board in another dimension (real Postgres)',
  () => {
    let kit: TestKit;
    let world: WorldService;
    let fixtures: typeof import('@hexoflat/engine/content/boards/transition-fixtures');
    let support: typeof import('./world-test-support');
    let store: typeof import('../expedition/expedition-store');

    beforeAll(async () => {
      vi.resetModules();
      vi.doMock(CATALOGUE, async (importOriginal) => {
        const original = await importOriginal<typeof Catalogue>();
        const { withTransitionFixture } =
          await import('@hexoflat/engine/content/boards/transition-fixtures');
        return {
          ...original,
          BOARD_CATALOGUE: withTransitionFixture(original.BOARD_CATALOGUE, original),
        };
      });
      fixtures = await import('@hexoflat/engine/content/boards/transition-fixtures');
      support = await import('./world-test-support');
      store = await import('../expedition/expedition-store');
      const { createTestKit } = await import('../player/player-test-kit');
      const { WorldService: Service } = await import('./world.service');
      kit = createTestKit();
      world = new Service(kit.db, kit.heroes);
    });

    afterAll(async () => {
      await kit.close();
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

    it('REQ-TR-02 the hero travels there, gets a FOGGED projection and the board is saved', async () => {
      const { userId, heroId, expeditionId } = await campBesideFixtureGate();
      const travelled = await send(userId, heroId, 'WORLD_TRAVEL', {
        via: { kind: 'gate', coordinates: fixtures.FIXTURE_GATE_AT },
      });
      expect(travelled).toMatchObject({ result: 'applied' });
      expect(travelled.travel?.locationKey).toBe(fixtures.FIXTURE_BOARD);
      const projected = travelled.travel!.world as {
        map: { tiles: { isRevealed: boolean }[] };
        descriptor: { kind: string; id: string };
      };
      expect(projected.descriptor).toMatchObject({ kind: 'STATIC', id: fixtures.FIXTURE_BOARD });
      expect(projected.map.tiles.some(({ isRevealed }) => !isRevealed)).toBe(true);
      expect(projected.map.tiles.some(({ isRevealed }) => isRevealed)).toBe(true);

      const held = await presence(userId, heroId);
      expect(held.locationKey).toBe(fixtures.FIXTURE_BOARD);
      expect(held.coordinates).toEqual(fixtures.FIXTURE_ARRIVAL);
      expect((projected as { heroCoordinates?: unknown }).heroCoordinates).toEqual(
        fixtures.FIXTURE_ARRIVAL,
      );
      expect(
        await store.readServerDocument(kit.db, expeditionId, `srv-world:${held.mapId}`),
      ).not.toBeNull();
      const again = (await world.ensure(userId, heroId, fixtures.FIXTURE_BOARD as never)) as {
        mapId: string;
      };
      expect(again.mapId).toBe(held.mapId);
    });

    it('REQ-TR-05 the projection sends the client no transition target', async () => {
      const { userId, heroId, entered } = await campBesideFixtureGate();
      const camp = await world.ensure(userId, heroId, 'camping');
      for (const answer of [entered, camp]) {
        const json = JSON.stringify(answer);
        expect(json).not.toContain('transition');
        expect(json).not.toContain(fixtures.FIXTURE_BOARD);
      }
    });
  },
);
