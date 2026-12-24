import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { hideCells } from '@hexoflat/engine/world/exploration-test-setup';
import { tokenOnBoard } from '@hexoflat/engine/world/token-commands';
import { ensureExpedition } from '../expedition/expedition-store';
import * as worldDocuments from './world-documents';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import { onHeldMap, placeHeroIn, readStoredWorld, servedHeroCell } from './world-test-support';
import { WorldService, type WorldResponse } from './world.service';

const dbAvailable = inject('dbAvailable');

describe.skipIf(!dbAvailable)('REQ-TOOL-13 a tool in the ring over the API (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  async function player() {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(world, userId, heroId, 'camping');
    const progress = async () =>
      (await kit.service.snapshot(userId, heroId)).aggregates.progress! as {
        revision: number;
        state: { knowledge: unknown };
      };
    const served = async () => (await world.snapshot(userId, heroId)) as ClientWorldSnapshot;
    const send = async (
      type: string,
      payload: Record<string, unknown> = {},
      commandId: string = randomUUID(),
    ): Promise<WorldResponse> => {
      const { revision, state } = await progress();
      return world.execute(userId, {
        commandId,
        heroId,
        aggregate: 'progress',
        expectedRevision: revision,
        command: { type, payload: { heroId, ...onHeldMap(type, payload, state) } },
      });
    };
    const toolToken = async () =>
      (await served()).tokens.filter(({ id }) => id.startsWith(`${heroId}:`));
    const { reach, cells, tokens } = await served();
    const onBoard = new Set(cells.map(({ coordinates }) => coordinateKey(coordinates)));
    const ring = getHexNeighbors(servedHeroCell({ tokens })!).filter((cell) =>
      onBoard.has(coordinateKey(cell)),
    );
    const step = reach.find(({ steps }) => steps === 1)!.at;
    return { userId, heroId, hand: `${heroId}:hand:weapon`, send, progress, toolToken, ring, step };
  }

  it('REQ-TOOL-13 places, turns, blocks a step, returns and walks again', async () => {
    const { hand, send, progress, toolToken, ring, step } = await player();
    const { knowledge } = (await progress()).state;

    expect(await send('TOOL_PLACE', { toolId: hand, cell: ring[0] })).toMatchObject({
      result: 'applied',
    });
    expect(await toolToken()).toEqual([{ id: hand, kind: 'hand', coordinates: ring[0] }]);

    expect(await send('TOOL_PLACE', { toolId: hand, cell: ring[1] })).toMatchObject({
      result: 'applied',
    });
    expect(await toolToken()).toEqual([{ id: hand, kind: 'hand', coordinates: ring[1] }]);

    expect(await send('WORLD_MOVE_TO', { target: step })).toMatchObject({
      result: 'rejected',
      code: 'TOOL_IN_RING',
    });
    expect(await toolToken()).toHaveLength(1);

    expect(await send('TOOL_RETURN')).toMatchObject({ result: 'applied' });
    expect(await toolToken()).toEqual([]);
    expect((await progress()).state.knowledge).toEqual(knowledge);
    expect(await send('TOOL_RETURN')).toMatchObject({
      result: 'rejected',
      code: 'TOOL_RING_EMPTY',
    });
    expect(await send('WORLD_MOVE_TO', { target: step })).toMatchObject({ result: 'applied' });
  });

  it('REQ-TOOL-13 a repeated commandId changes nothing', async () => {
    const { hand, send, progress, toolToken, ring } = await player();
    const commandId = randomUUID();
    await send('TOOL_PLACE', { toolId: hand, cell: ring[0] }, commandId);
    await send('TOOL_PLACE', { toolId: hand, cell: ring[1] });
    const { revision } = await progress();

    const replay = await send('TOOL_PLACE', { toolId: hand, cell: ring[0] }, commandId);

    expect(replay).toMatchObject({ result: 'applied', replayed: true });
    expect((await progress()).revision).toBe(revision);
    expect(await toolToken()).toEqual([{ id: hand, kind: 'hand', coordinates: ring[1] }]);
  });

  it('REQ-TOOL-13 the tool of another player is refused', async () => {
    const [mine, other] = [await player(), await player()];

    expect(await mine.send('TOOL_PLACE', { toolId: other.hand, cell: mine.ring[0] })).toMatchObject(
      { result: 'rejected', code: 'TOOL_NOT_AVAILABLE' },
    );
    expect(await mine.toolToken()).toEqual([]);
    expect(await other.toolToken()).toEqual([]);
  });

  it('REQ-TOOL-18 the events of place, turn and return show the tool', async () => {
    const { hand, send, ring } = await player();
    const { mapId: boardId } = (await send('WORLD_ENTER', { locationKey: 'camping' })).hero!;
    const [first, second] = ring;
    const eventsOf = async (type: string, payload?: Record<string, unknown>) =>
      (await send(type, payload)).tokenEvents;

    expect(await eventsOf('TOOL_PLACE', { toolId: hand, cell: first })).toEqual([
      { type: 'TOKEN_PLACED', payload: { tokenId: hand, boardId, at: first } },
    ]);
    expect(await eventsOf('TOOL_PLACE', { toolId: hand, cell: second })).toEqual([
      { type: 'TOKEN_MOVED', payload: { tokenId: hand, boardId, from: first, to: second } },
    ]);
    expect(await eventsOf('TOOL_RETURN')).toEqual([
      { type: 'TOKEN_REMOVED', payload: { tokenId: hand, boardId, at: second } },
    ]);
  });

  it('REQ-TOOL-18 a token on a hidden cell appears neither in the events nor in the snapshot', async () => {
    const { userId, heroId, hand, send, toolToken, ring } = await player();
    const { mapId } = (await send('WORLD_ENTER', { locationKey: 'camping' })).hero!;
    const load = worldDocuments.loadWorldDocument;
    const spy = vi
      .spyOn(worldDocuments, 'loadWorldDocument')
      .mockImplementation(async (tx, input) => {
        const held = await load(tx, input);
        if (held?.map.id === mapId) hideCells(held.map, ring[0]);
        return held;
      });
    try {
      const placed = await send('TOOL_PLACE', { toolId: hand, cell: ring[0] });
      expect(placed.result).toBe('applied');
      expect(placed).not.toHaveProperty('tokenEvents');
      expect(await toolToken()).toEqual([]);
    } finally {
      spy.mockRestore();
    }
    const stored = await readStoredWorld(
      kit.db,
      await ensureExpedition(kit.db, userId, heroId),
      mapId,
    );
    expect(tokenOnBoard(stored.map, hand)).not.toBeNull();
  });
});
