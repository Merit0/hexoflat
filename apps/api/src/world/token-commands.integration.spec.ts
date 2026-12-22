import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import { onHeldMap } from './world-test-support';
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

    it('REQ-CMD-06 entering a laid-out board answers with the same payload shape', async () => {
      const { userId, heroId } = await kit.newPlayer();
      const entered = await send(userId, heroId, 'WORLD_ENTER', { locationKey: 'camping' });
      expect(entered.result).toBe('applied');
      expect(entered).not.toHaveProperty('tokenEvents');
      expect(shapeOf(entered)).toMatchSnapshot();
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
