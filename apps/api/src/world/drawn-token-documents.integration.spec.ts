import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { ServerWorld } from '@hexoflat/engine';
import type { THexobject } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { croupierOf } from '@hexoflat/engine/world/game-boards';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { tokenOnBoard } from '@hexoflat/engine/world/token-commands';
import {
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import { readDrawnChanges } from './drawn-token-documents';
import { deleteWorldDocuments } from './world-documents';
import {
  onHeldMap,
  placeHeroIn,
  readStoredWorld,
  servedHeroCell,
  storeHeroOn,
} from './world-test-support';
import { WorldService } from './world.service';

const KEY = 'srv-drawn-tokens';
const TREE = '5:5';
const ROCK = '10:2';
const BESIDE_TREE = '4:5';
const BESIDE_GATE = '8:5';
const SILESIA_GATE = '9:5';
const CAMP_GATE = '7:4';

type Player = { userId: string; heroId: string; expeditionId: string; boardId: string };

describe.skipIf(!inject('dbAvailable'))('REQ-TF drawn token changes (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  const served = async ({ userId, heroId }: Player) =>
    (await new WorldService(kit.db, kit.heroes).snapshot(userId, heroId)) as ClientWorldSnapshot;

  const kindsAt = ({ tokens }: ClientWorldSnapshot, cell: string) =>
    tokens
      .filter(({ coordinates: { columnIndex, rowIndex } }) => `${columnIndex}:${rowIndex}` === cell)
      .map(({ kind }) => kind);

  const documentOf = ({ expeditionId }: Player) => readServerDocument(kit.db, expeditionId, KEY);
  const writeDocument = ({ expeditionId }: Player, raw: string) =>
    kit.db.transaction((tx) => writeServerDocument(tx, expeditionId, KEY, raw));
  const heldBoard = ({ expeditionId, boardId }: Player) =>
    readStoredWorld(kit.db, expeditionId, boardId);

  async function heroInSilesia(): Promise<Player> {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(world, userId, heroId, 'silesia');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const { boardId } = (await world.snapshot(userId, heroId)) as ClientWorldSnapshot;
    return { userId, heroId, expeditionId, boardId };
  }

  async function played(player: Player, play: (held: ServerWorld) => void, at = BESIDE_GATE) {
    const held = await heldBoard(player);
    play(held);
    exploreCells(held.map, parseCoordinateKey(TREE));
    await storeHeroOn(kit.db, player, held, parseCoordinateKey(at));
  }

  const cut = ({ map }: ServerWorld, cell: string) =>
    croupierOf(map).removeToken(map, `${map.id}:${cell}`);

  function mine({ map }: ServerWorld): void {
    const rock = tokenOnBoard(map, `${map.id}:${ROCK}`) as THexobject & { resource: object };
    croupierOf(map).changeTokenState(map, rock.id, {
      ...rock,
      resource: { ...rock.resource, amount: 1 },
    } as THexobject);
  }

  async function harvested(at = BESIDE_GATE): Promise<Player> {
    const player = await heroInSilesia();
    await played(
      player,
      (held) => {
        cut(held, TREE);
        mine(held);
      },
      at,
    );
    return player;
  }

  async function send({ userId, heroId }: Player, type: string, payload: Record<string, unknown>) {
    const { revision, state } = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    return world.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: revision,
      command: {
        type,
        payload: { heroId, ...onHeldMap(type, payload, state) },
      },
    });
  }

  const enter = (player: Player, boardId: string, gate: string) =>
    send(player, 'WORLD_INTERACT', {
      toolId: `${player.heroId}:hand:weapon`,
      targetId: `${boardId}:${gate}`,
      action: 'ENTER',
    });

  it('REQ-TF-041 REQ-TF-042 REQ-TF-054 one small document keeps both changes', async () => {
    const player = await harvested();
    const { boardId } = player;

    expect(JSON.parse((await documentOf(player))!)).toEqual({
      format: 'drawn-tokens-v1',
      boards: {
        [boardId]: [
          {
            change: 'CHANGED',
            id: `${boardId}:${ROCK}`,
            hexobjectKey: 'rock',
            state: { resource: { amount: 1 } },
          },
          { change: 'REMOVED', id: `${boardId}:${TREE}`, hexobjectKey: 'tree' },
        ],
      },
    });
    const { map } = await heldBoard(player);
    expect(tokenOnBoard(map, `${boardId}:${TREE}`)).toBeNull();
    expect(tokenOnBoard(map, `${boardId}:${ROCK}`)).toMatchObject({ resource: { amount: 1 } });
  });

  it('REQ-TF-043 an untouched board writes no document', async () => {
    const player = await heroInSilesia();
    await played(player, () => undefined);

    expect(await documentOf(player)).toBeNull();
    expect(kindsAt(await served(player), TREE)).toEqual(['tree']);
  });

  it('REQ-TF-046 the hero walks onto the freed cell and stands there after a reload', async () => {
    const player = await harvested(BESIDE_TREE);

    const moved = await send(player, 'WORLD_MOVE_TO', { target: parseCoordinateKey(TREE) });

    expect(moved).toMatchObject({ result: 'applied' });
    const first = await served(player);
    expect(servedHeroCell(first)).toEqual(parseCoordinateKey(TREE));
    expect(kindsAt(first, TREE)).toEqual(['hero']);
    expect((await served(player)).tokens).toEqual(first.tokens);
  });

  it('REQ-TF-047 the changes survive a trip through the gate to the camp and back', async () => {
    const player = await harvested();
    const { boardId } = player;
    const before = await documentOf(player);

    const left = await enter(player, boardId, SILESIA_GATE);
    expect(left).toMatchObject({ result: 'applied', travel: { locationKey: 'camping' } });
    const back = await enter(player, left.hero!.mapId, CAMP_GATE);

    expect(back).toMatchObject({ result: 'applied', hero: { mapId: boardId } });
    expect(kindsAt(await served(player), TREE)).toEqual([]);
    expect(await documentOf(player)).toBe(before);
    const { map } = await heldBoard(player);
    expect(tokenOnBoard(map, `${boardId}:${ROCK}`)).toMatchObject({ resource: { amount: 1 } });
  });

  it('REQ-TF-048 REQ-TF-050 a new token replaces the removed one over many saves', async () => {
    const player = await heroInSilesia();
    await played(player, (held) => {
      cut(held, TREE);
      croupierOf(held.map).placeNewToken(held.map, parseCoordinateKey(TREE), (id) =>
        HexObjectFactory.create(id, 'rock'),
      );
    });
    const first = await served(player);
    const document = await documentOf(player);

    for (let cycle = 0; cycle < 3; cycle += 1) await played(player, () => undefined);

    const last = await served(player);
    expect(kindsAt(last, TREE)).toEqual(['rock']);
    expect(last.tokens).toEqual(first.tokens);
    expect(await documentOf(player)).toBe(document);
  });

  it('REQ-TF-047 a deleted board takes its changes along', async () => {
    const player = await harvested();

    await kit.db.transaction((tx) =>
      deleteWorldDocuments(tx, player.expeditionId, [player.boardId]),
    );

    expect(JSON.parse((await documentOf(player))!)).toEqual({
      format: 'drawn-tokens-v1',
      boards: {},
    });
  });

  const tree = (boardId: string) => ({ id: `${boardId}:${TREE}`, hexobjectKey: 'tree' });
  const removed = (boardId: string) => ({ change: 'REMOVED', ...tree(boardId) });

  it.each([
    { name: 'two removals', of: (id: string) => [removed(id), removed(id)] },
    {
      name: 'a removal and a change',
      of: (id: string) => [
        removed(id),
        { change: 'CHANGED', ...tree(id), state: { resource: { amount: 2 } } },
      ],
    },
    {
      name: 'a wrong type',
      of: (id: string) => [
        { change: 'CHANGED', ...tree(id), state: { resource: { amount: 'two' } } },
      ],
    },
    { name: 'another board', of: () => [removed(randomUUID())] },
    { name: 'an empty list', of: () => [] },
  ])('REQ-TF-049 $name makes a damaged save that stays as it is', async ({ of }) => {
    const player = await heroInSilesia();
    const { userId, heroId, boardId } = player;
    const raw = JSON.stringify({ format: 'drawn-tokens-v1', boards: { [boardId]: of(boardId) } });
    await writeDocument(player, raw);

    await expect(world.snapshot(userId, heroId)).rejects.toMatchObject({
      code: 'SAVE_DOCUMENT_INVALID',
    });
    expect(await documentOf(player)).toBe(raw);
  });

  it('REQ-TF-061 the document keeps separate records for the instances of one cell', async () => {
    const player = await heroInSilesia();
    const { boardId, expeditionId } = player;
    const changes = [
      removed(boardId),
      { ...removed(boardId), id: `${boardId}:${TREE}#1` },
      {
        change: 'CHANGED',
        ...tree(boardId),
        id: `${boardId}:${TREE}#2`,
        state: { resource: { amount: 2 } },
      },
    ];
    await writeDocument(
      player,
      JSON.stringify({ format: 'drawn-tokens-v1', boards: { [boardId]: changes } }),
    );

    const read = await kit.db.transaction((tx) => readDrawnChanges(tx, expeditionId, boardId));

    expect(read).toEqual(changes);
  });

  it.each(['#0', '#01', ':1', '#1#2'])(
    'REQ-TF-060 the document refuses the malformed slot %s',
    async (suffix) => {
      const player = await heroInSilesia();
      const { boardId, expeditionId } = player;
      const change = { ...removed(boardId), id: `${boardId}:${TREE}${suffix}` };
      await writeDocument(
        player,
        JSON.stringify({ format: 'drawn-tokens-v1', boards: { [boardId]: [change] } }),
      );

      const read = kit.db.transaction((tx) => readDrawnChanges(tx, expeditionId, boardId));

      await expect(read).rejects.toMatchObject({ code: 'SAVE_DOCUMENT_INVALID' });
    },
  );

  it('REQ-TF-049 an unknown format is an unsupported save', async () => {
    const player = await heroInSilesia();
    await writeDocument(player, JSON.stringify({ format: 'drawn-tokens-v2', boards: {} }));

    await expect(world.snapshot(player.userId, player.heroId)).rejects.toMatchObject({
      code: 'SAVE_FORMAT_UNSUPPORTED',
    });
  });
});
