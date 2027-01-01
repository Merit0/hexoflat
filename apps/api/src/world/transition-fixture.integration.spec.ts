import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import type * as Catalogue from '@hexoflat/engine/content/boards/board-catalogue';
import type * as ContentMap from '@hexoflat/engine/content/content-map';
import type { TestKit } from '../player/player-test-kit';
import type { WorldService } from './world.service';

const CATALOGUE = '@hexoflat/engine/content/boards/board-catalogue';
const CONTENT_MAP = '@hexoflat/engine/content/content-map';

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
      vi.doMock(CONTENT_MAP, async (importOriginal) => {
        const original = await importOriginal<typeof ContentMap>();
        const { contentWithGateBack } =
          await import('@hexoflat/engine/content/boards/transition-fixtures');
        return { ...original, CONTENT: contentWithGateBack(original.CONTENT) };
      });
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
      const camp = await support.readStoredWorld(kit.db, expeditionId, mapId);
      const gate = fixtures.FIXTURE_GATE_AT;
      await support.storeHeroOn(kit.db, { heroId, expeditionId }, camp, {
        columnIndex: gate.columnIndex - 1,
        rowIndex: gate.rowIndex,
      });
      const gateId = `${mapId}:${gate.columnIndex}:${gate.rowIndex}`;
      return { userId, heroId, expeditionId, entered, gateId };
    }

    it.skip('REQ-TR-02 the hero travels there, gets a FOGGED projection and the board is saved @needs-tokens:drawn', async () => {
      const { userId, heroId, expeditionId, gateId } = await campBesideFixtureGate();
      const travelled = await send(userId, heroId, 'WORLD_INTERACT', {
        toolId: `${heroId}:hand:weapon`,
        targetId: gateId,
        action: 'ENTER',
      });
      expect(travelled).toMatchObject({ result: 'applied' });
      expect(travelled.travel?.locationKey).toBe(fixtures.FIXTURE_BOARD);
      const projected = travelled.travel!.world as {
        cells: { kind: 'revealed' | 'hidden' }[];
        descriptor: { kind: string; id: string };
      };
      expect(projected.descriptor).toMatchObject({ kind: 'STATIC', id: fixtures.FIXTURE_BOARD });
      expect(projected.cells.some(({ kind }) => kind === 'hidden')).toBe(true);
      expect(projected.cells.some(({ kind }) => kind === 'revealed')).toBe(true);

      const held = await presence(userId, heroId);
      expect(held.locationKey).toBe(fixtures.FIXTURE_BOARD);
      expect(held.coordinates).toEqual(fixtures.FIXTURE_ARRIVAL);
      expect(support.servedHeroCell(projected)).toEqual(fixtures.FIXTURE_ARRIVAL);
      expect(
        await store.readServerDocument(kit.db, expeditionId, `srv-world:${held.mapId}`),
      ).not.toBeNull();
      const again = (await world.ensure(userId, heroId, fixtures.FIXTURE_BOARD as never)) as {
        boardId: string;
      };
      expect(again.boardId).toBe(held.mapId);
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
