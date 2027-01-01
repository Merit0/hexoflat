import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import { journeyOf, journeyTop } from '@hexoflat/engine/world/journey';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { ensureExpedition } from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import { onHeldMap, placeHeroIn, readStoredWorld, storeHeroOn } from './world-test-support';
import { WorldService } from './world.service';
import { readWorldIndex } from './world-index';

describe.skipIf(!inject('dbAvailable'))('the journey on the server (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => kit.close());

  it.each([
    { from: 'silesia', side: 'E', to: 'silesia-east' },
    { from: 'silesia-east', side: 'W', to: 'silesia' },
  ] as const)(
    'REQ-JR-02 a crossing from $from keeps the hero journey through reload',
    async ({ from, side, to }) => {
      const { userId, heroId } = await kit.newPlayer();
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      await placeHeroIn(world, userId, heroId, from);
      const mapId = (await readWorldIndex(kit.db, expeditionId)).surface[from]!;
      const held = await readStoredWorld(kit.db, expeditionId, mapId);
      const exit = held.map.cells.find((tile) => tile.mapConnector === side)!;
      await storeHeroOn(kit.db, { heroId, expeditionId }, held, exit.coordinates);
      const { progress } = (await kit.service.snapshot(userId, heroId)).aggregates;
      const type = 'WORLD_TRAVEL';

      const result = await world.execute(userId, {
        commandId: randomUUID(),
        heroId,
        aggregate: 'progress',
        expectedRevision: progress!.revision,
        command: {
          type,
          payload: { heroId, ...onHeldMap(type, { via: { kind: 'exit' } }, progress!.state) },
        },
      });

      expect(result).toMatchObject({ result: 'applied', hero: { locationKey: to } });
      const after = (await kit.service.snapshot(userId, heroId)).aggregates.progress!
        .state as ProgressState;
      const top = journeyTop(journeyOf(after));
      expect(top).toMatchObject({
        board: to,
        mapId: result.hero!.mapId,
        cell: result.hero!.coordinates,
      });
      const reloaded = new WorldService(kit.db, kit.heroes);
      const served = (await reloaded.snapshot(userId, heroId)) as ClientWorldSnapshot;
      expect(served).toMatchObject({ locationKey: top.board, boardId: top.mapId });
      expect(served.tokens.filter(({ kind }) => kind === 'hero')).toMatchObject([
        { coordinates: top.cell },
      ]);
    },
  );
});
