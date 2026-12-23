import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS, type THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { GameBoards } from '@hexoflat/engine/world/game-boards';
import { putTestToken, testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { fixtureTokenId } from '@hexoflat/engine/world/token-ids-test-setup';
import { expeditionBlobs } from '../db/schema';
import {
  deleteServerDocuments,
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import * as worldDocuments from './world-documents';
import { readWorldIndex, writeWorldIndex } from './world-index';
import { onHeldMap, placeHeroIn, readStoredWorld, storeHeroOn } from './world-test-support';
import { WorldService } from './world.service';

interface Gate {
  mapId: string;
  at: IHexCoordinates;
  key: THexobjectKey;
  overrides?: Record<string, unknown>;
}

const DELVE_ENTRANCE_AT = { columnIndex: 10, rowIndex: 3 };
const OLD_DRAWING = { drawingHash: 'drawn-before' };

describe.skipIf(!inject('dbAvailable'))('the owner map of a stored board (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => kit.close());

  async function heroIn(locationKey: string) {
    const { userId, heroId } = await kit.newPlayer();
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    await placeHeroIn(world, userId, heroId, locationKey);
    const { boardId } = (await world.snapshot(userId, heroId)) as ClientWorldSnapshot;
    return { userId, heroId, expeditionId, boardId };
  }
  type Player = Awaited<ReturnType<typeof heroIn>>;

  async function commandOf({ userId, heroId }: Player, type: string, payload: object) {
    const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    return {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: progress.revision,
      command: { type, payload: { heroId, ...onHeldMap(type, { ...payload }, progress.state) } },
    };
  }

  const travel = async (player: Player, via: object) =>
    world.execute(player.userId, await commandOf(player, 'WORLD_TRAVEL', { via }));

  const rowsOf = ({ expeditionId }: Player) =>
    kit.db
      .select()
      .from(expeditionBlobs)
      .where(eq(expeditionBlobs.expeditionId, expeditionId))
      .orderBy(expeditionBlobs.key);

  async function rewriteBoard({ expeditionId, boardId }: Player, change: object) {
    const key = worldDocuments.worldDocumentKey(boardId);
    const saved = JSON.parse((await readServerDocument(kit.db, expeditionId, key))!) as object;
    await kit.db.transaction((tx) =>
      writeServerDocument(tx, expeditionId, key, JSON.stringify({ ...saved, ...change })),
    );
  }

  async function servedWorld({ userId, heroId }: Player) {
    const { boardId, locationKey, cells, tokens } = (await world.snapshot(
      userId,
      heroId,
    )) as ClientWorldSnapshot;
    return { boardId, locationKey, cells, tokens };
  }

  function withGates(gates: readonly Gate[]) {
    const load = worldDocuments.loadWorldDocument;
    return vi.spyOn(worldDocuments, 'loadWorldDocument').mockImplementation(async (tx, input) => {
      const held = await load(tx, input);
      const gate = gates.find(({ mapId }) => mapId === input.mapId);
      if (!held || !gate) return held;
      testGame().load(held);
      const { at, key, overrides } = gate;
      const token = HexObjectFactory.create(fixtureTokenId(key, at), key, overrides);
      putTestToken(held.map, held.map.tileAt(at)!, token);
      exploreCells(held.map, at);
      return held;
    });
  }

  async function dropGate({ expeditionId }: Player, { mapId, at }: Gate) {
    const held = await readStoredWorld(kit.db, expeditionId, mapId);
    putTestToken(held.map, held.map.tileAt(at)!, null);
    await kit.db.transaction((tx) => worldDocuments.saveWorldDocument(tx, expeditionId, held));
  }

  const groundBeside = async ({ expeditionId }: Player, mapId: string, at: IHexCoordinates) => {
    const { map } = await readStoredWorld(kit.db, expeditionId, mapId);
    return getHexNeighbors(at).find((hex) => map.tileAt(hex)?.cellType === 'ground')!;
  };

  describe('REQ-BOARD-MAP-05 a silesia board stored under silesia-north', () => {
    it.each([
      ['the current drawing', {}],
      ['an older drawing', OLD_DRAWING],
    ])('REQ-BOARD-MAP-05 is refused with %s and stays as it was', async (_, drawing) => {
      const player = await heroIn('silesia');
      await rewriteBoard(player, { locationKey: 'silesia-north', ...drawing });
      const before = await rowsOf(player);
      using opening = vi.spyOn(GameBoards.prototype, 'open');

      const loading = world.ensure(player.userId, player.heroId, 'silesia');

      await expect(loading).rejects.toMatchObject({ code: 'SAVE_DOCUMENT_INVALID' });
      expect(opening).not.toHaveBeenCalled();
      expect(await rowsOf(player)).toEqual(before);
    });

    it('REQ-BOARD-MAP-05 is refused by a command replay', async () => {
      const player = await heroIn('silesia');
      const { reach } = (await world.snapshot(player.userId, player.heroId)) as ClientWorldSnapshot;
      const command = await commandOf(player, 'WORLD_MOVE_TO', { target: reach[0].at });
      expect(await world.execute(player.userId, command)).toMatchObject({ result: 'applied' });
      await rewriteBoard(player, { locationKey: 'silesia-north' });
      const before = await rowsOf(player);
      using opening = vi.spyOn(GameBoards.prototype, 'open');

      const replay = world.execute(player.userId, command);

      await expect(replay).rejects.toMatchObject({ code: 'SAVE_DOCUMENT_INVALID' });
      expect(opening).not.toHaveBeenCalled();
      expect(await rowsOf(player)).toEqual(before);
    });
  });

  it.each([
    ['a static board', 'silesia', {}],
    ['a static board of an older drawing', 'silesia', OLD_DRAWING],
    ['a dungeon level', 'cave', {}],
  ])('REQ-BOARD-MAP-07 loads %s from its own document', async (_, locationKey, change) => {
    const player = await heroIn(locationKey);
    const before = await servedWorld(player);
    await rewriteBoard(player, change);

    const loaded = await servedWorld(player);

    expect(loaded).toEqual(before);
    expect(loaded.locationKey).toBe(locationKey);
  });

  it('REQ-BOARD-MAP-08 the hero crosses to the next static map and back', async () => {
    const player = await heroIn('silesia');
    const { expeditionId, boardId } = player;
    const held = await readStoredWorld(kit.db, expeditionId, boardId);
    const exit = held.map.cells.find(({ mapConnector }) => mapConnector === 'E')!;
    await storeHeroOn(kit.db, player, held, exit.coordinates);

    const there = await travel(player, { kind: 'exit' });
    const east = await readStoredWorld(kit.db, expeditionId, there.hero!.mapId);
    const wayBack = east.map.cells.find(({ mapConnector }) => mapConnector === 'W')!;
    await storeHeroOn(kit.db, player, east, wayBack.coordinates);
    const back = await travel(player, { kind: 'exit' });

    expect(there).toMatchObject({ result: 'applied', hero: { locationKey: 'silesia-east' } });
    expect(back).toMatchObject({ result: 'applied', hero: { mapId: boardId } });
  });

  it.each([
    ['damaged', { board: {} }, 'SAVE_DOCUMENT_INVALID'],
    ['of an unsupported format', { format: 'static-board' }, 'SAVE_FORMAT_UNSUPPORTED'],
  ])('REQ-BOARD-MAP-10 a crossing to a board that is %s is refused', async (_, change, code) => {
    const player = await heroIn('silesia');
    const { userId, heroId, expeditionId, boardId } = player;
    const held = await readStoredWorld(kit.db, expeditionId, boardId);
    const exit = held.map.cells.find(({ mapConnector }) => mapConnector === 'E')!;
    await storeHeroOn(kit.db, player, held, exit.coordinates);
    const there = await travel(player, { kind: 'exit' });
    const east = await readStoredWorld(kit.db, expeditionId, there.hero!.mapId);
    const wayBack = east.map.cells.find(({ mapConnector }) => mapConnector === 'W')!;
    await storeHeroOn(kit.db, player, east, wayBack.coordinates);
    await rewriteBoard(player, change);
    const documents = await rowsOf(player);
    const { progress } = (await kit.service.snapshot(userId, heroId)).aggregates;

    const crossing = travel(player, { kind: 'exit' });

    await expect(crossing).rejects.toMatchObject({ code });
    expect(await rowsOf(player)).toEqual(documents);
    expect((await kit.service.snapshot(userId, heroId)).aggregates.progress).toEqual(progress);
  });

  it('REQ-BOARD-MAP-08 the hero enters a dungeon and leaves it', async () => {
    const player = await heroIn('silesia');
    const { userId, heroId, expeditionId, boardId } = player;
    const stand = await groundBeside(player, boardId, DELVE_ENTRANCE_AT);
    await storeHeroOn(kit.db, player, await readStoredWorld(kit.db, expeditionId, boardId), stand);
    const gates: Gate[] = [
      {
        mapId: boardId,
        at: DELVE_ENTRANCE_AT,
        key: HEXOBJECT_KEYS.CAVE_ENTRANCE,
        overrides: { delveProfileId: 'silesia-cave-north' },
      },
    ];
    using loading = withGates(gates);

    const entered = await travel(player, { kind: 'gate', coordinates: DELVE_ENTRANCE_AT });
    const { presence } = (await kit.service.snapshot(userId, heroId)).aggregates.progress!
      .state as ProgressState;
    const { mapId, coordinates } = presence!;
    const at = await groundBeside(player, mapId, coordinates);
    await dropGate(player, gates[0]);
    gates.splice(0, 1, { mapId, at, key: HEXOBJECT_KEYS.CAVE_EXIT });
    const left = await travel(player, { kind: 'gate', coordinates: at });

    expect(loading).toHaveBeenCalled();
    expect(entered, entered.code).toMatchObject({
      result: 'applied',
      hero: { locationKey: 'cave' },
    });
    expect(left, left.code).toMatchObject({ result: 'applied', hero: { mapId: boardId } });
  });

  it('REQ-BOARD-MAP-09 loads a board whose id is not in the index', async () => {
    const player = await heroIn('silesia');
    const before = await servedWorld(player);
    const { surface, delves } = await readWorldIndex(kit.db, player.expeditionId);
    await kit.db.transaction((tx) =>
      writeWorldIndex(tx, player.expeditionId, {
        surface: { ...surface, silesia: undefined },
        delves,
      }),
    );

    expect(await servedWorld(player)).toEqual(before);
  });

  it('REQ-BOARD-MAP-09 loads a board of an expedition without an index', async () => {
    const player = await heroIn('silesia');
    const before = await servedWorld(player);
    await kit.db.transaction((tx) => deleteServerDocuments(tx, player.expeditionId, ['srv-index']));

    expect(await servedWorld(player)).toEqual(before);
  });
});
