import { ensureExpedition } from '../expedition/expedition-store';
import { tokenAtHex } from '@hexoflat/engine/world/token-commands';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import {
  EHexActionTypeForTests,
  onHeldMap,
  placeHeroIn,
  readStoredWorld,
} from './world-test-support';
import { WorldService, worldResponseSchema, type WorldResponse } from './world.service';

const dbAvailable = inject('dbAvailable');

const TOKEN_EVENT = /TOKEN_(PLACED|MOVED|REMOVED|STATE_CHANGED)/;

function shapeOf(response: WorldResponse) {
  return {
    result: response.result,
    keys: Object.keys(response)
      .filter((key) => key !== 'tokenEvents')
      .sort(),
    events: [...new Set(response.events.map(({ type }) => type))].sort(),
    effects: [
      ...new Set(response.effects.map((effect) => JSON.stringify(Object.keys(effect).sort()))),
    ].sort(),
    revealed: response.revealed.length > 0,
  };
}

const held = (response: WorldResponse, key: string) => {
  const inventory = response.aggregates.inventory?.state as InventoryState | undefined;
  return inventory
    ? [...inventory.bag, ...Object.values(inventory.equip)].filter((cell) => cell?.key === key)
        .length
    : 0;
};

it('REQ-WB-0B REQ-MOVE-53 requires reach only for a loaded world and rejects tileDiffs', () => {
  const response: WorldResponse = {
    commandId: randomUUID(),
    result: 'applied',
    events: [],
    revealed: [],
    reach: [],
    effects: [],
    hero: {
      locationKey: 'camping',
      mapId: 'camp',
      coordinates: { columnIndex: 0, rowIndex: 0 },
    },
    aggregates: {},
  };
  const { reach, ...base } = response;
  const early = { ...base, result: 'rejected', code: 'QUEST_OPEN', hero: null };
  expect(worldResponseSchema.safeParse(response).success).toBe(true);
  expect(worldResponseSchema.safeParse(base).success).toBe(false);
  expect(worldResponseSchema.safeParse(early).success).toBe(true);
  expect(worldResponseSchema.safeParse({ ...early, reach }).success).toBe(false);
  expect(worldResponseSchema.safeParse({ ...response, tileDiffs: [] }).success).toBe(false);
});

describe.skipIf(!dbAvailable)(
  'REQ-CMD-06 token commands stay inside the engine (real Postgres)',
  () => {
    let kit: TestKit;
    let world: WorldService;
    const answers: WorldResponse[] = [];

    beforeAll(() => {
      kit = createTestKit();
      world = new WorldService(kit.db, kit.heroes);
    });
    afterAll(async () => {
      await kit.close();
    });

    async function send(
      userId: string,
      heroId: string,
      type: string,
      payload: Record<string, unknown>,
    ): Promise<WorldResponse> {
      const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
      const response = await world.execute(userId, {
        commandId: randomUUID(),
        heroId,
        aggregate: 'progress',
        expectedRevision: progress.revision,
        command: { type, payload: { heroId, ...onHeldMap(type, payload, progress.state) } },
      });
      answers.push(response);
      return response;
    }

    const place = async (userId: string, heroId: string, key: string) =>
      (
        (await world.worldFixture(userId, heroId, { kind: 'place-hexobject', key })) as {
          coordinates: { columnIndex: number; rowIndex: number };
        }
      ).coordinates;

    it('REQ-CMD-06 entering a laid-out board answers with the same payload shape', async () => {
      const { userId, heroId } = await kit.newPlayer();
      const entered = await send(userId, heroId, 'WORLD_ENTER', { locationKey: 'camping' });
      expect(entered.result).toBe('applied');
      expect(entered).not.toHaveProperty('tokenEvents');
      expect(shapeOf(entered)).toMatchSnapshot();
    });

    it.skip('REQ-CMD-06 a finished pickup answers with the same payload shape', async () => {
      const { userId, heroId } = await kit.newPlayer();
      await send(userId, heroId, 'WORLD_ENTER', { locationKey: 'camping' });
      const spot = await place(userId, heroId, HEXOBJECT_KEYS.HEALTH_BOTTLE);
      const started = await send(userId, heroId, 'WORLD_ACTION', {
        coordinates: spot,
        actionType: EHexActionTypeForTests.TAKE,
        toolKey: HEXOBJECT_KEYS.HAND,
      });
      expect(started.result).toBe('applied');
      let finished: WorldResponse | null = null;
      for (let i = 0; i < 40 && !finished; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        const ticked = await send(userId, heroId, 'WORLD_TICK', {});
        if (held(ticked, HEXOBJECT_KEYS.HEALTH_BOTTLE) === 1) finished = ticked;
      }
      expect(finished).not.toBeNull();
      expect({ started: shapeOf(started), finished: shapeOf(finished!) }).toMatchSnapshot();
      expect(finished?.tokenEvents?.find(({ type }) => type === 'TOKEN_REMOVED')).toMatchObject({
        payload: { at: spot, boardId: started.hero?.mapId },
      });
      const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
      const replayed = await world.execute(userId, {
        commandId: finished!.commandId,
        heroId,
        aggregate: 'progress',
        expectedRevision: progress.revision,
        command: {
          type: 'WORLD_TICK',
          payload: { heroId, ...onHeldMap('WORLD_TICK', {}, progress.state) },
        },
      });
      expect(replayed.replayed).toBe(true);
      expect(replayed).not.toHaveProperty('tokenEvents');
    });

    it.skip('REQ-CMD-06 an opened chest answers with the same payload shape', async () => {
      const { userId, heroId } = await kit.newPlayer();
      await placeHeroIn(world, userId, heroId, 'cave');
      await send(userId, heroId, 'WORLD_ENTER', { locationKey: 'cave' });
      const spot = await place(userId, heroId, HEXOBJECT_KEYS.CHEST);
      const opened = await send(userId, heroId, 'WORLD_ACTION', {
        coordinates: spot,
        actionType: EHexActionTypeForTests.OPEN,
        toolKey: HEXOBJECT_KEYS.HAND,
      });
      expect(opened.result).toBe('applied');
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      const stored = await readStoredWorld(kit.db, expeditionId, opened.hero!.mapId);
      expect(tokenAtHex(stored.map, spot)?.hexobjectKey).toBe(HEXOBJECT_KEYS.CHEST_OPEN);
      expect({ ...shapeOf(opened), events: undefined }).toMatchSnapshot();
      expect(opened.events.map(({ type }) => type)).toContain('CONTAINER_OPENED');
    });

    it('REQ-CMD-06 the legacy answer fields carry no token command events', () => {
      expect(answers.length).toBeGreaterThan(0);
      for (const response of answers) {
        const answer = { ...response };
        delete answer.tokenEvents;
        expect(JSON.stringify(answer)).not.toMatch(TOKEN_EVENT);
      }
    });
  },
);
