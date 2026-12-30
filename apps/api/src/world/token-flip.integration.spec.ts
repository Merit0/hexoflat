import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import type { ServerWorld } from '@hexoflat/engine';
import type * as ContentMap from '@hexoflat/engine/content/content-map';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import type * as EnabledTokenKinds from '@hexoflat/engine/world/enabled-token-kinds';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { croupierOf } from '@hexoflat/engine/world/game-boards';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { tokenOnBoard } from '@hexoflat/engine/world/token-commands';
import { flipToken } from '@hexoflat/engine/world/token-flip';
import {
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import { onHeldMap, placeHeroIn, readStoredWorld, storeHeroOn } from './world-test-support';
import { WorldService } from './world.service';

vi.mock('@hexoflat/engine/content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithTwoSides } = await import('@hexoflat/engine/world/two-sided-test-setup');
  return { ...original, CONTENT: contentWithTwoSides(original.CONTENT) };
});
vi.mock('@hexoflat/engine/world/enabled-token-kinds', async (importOriginal) => {
  const { kindsWithItems } = await import('@hexoflat/engine/world/two-sided-test-setup');
  return kindsWithItems(await importOriginal<typeof EnabledTokenKinds>());
});

const TREE = '5:5';
const FREE = '4:4';
const BESIDE_GATE = '9:6';
const SILESIA_GATE = '9:5';
const CAMP_GATE = '7:4';
const DRAWN = 'srv-drawn-tokens';
const PLACED = 'srv-placement';

type Player = { userId: string; heroId: string; expeditionId: string; boardId: string };

describe.skipIf(!inject('dbAvailable'))('REQ-TS-012 a turned token (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  const held = ({ expeditionId, boardId }: Player) =>
    readStoredWorld(kit.db, expeditionId, boardId);
  const documentOf = ({ expeditionId }: Player, key: string) =>
    readServerDocument(kit.db, expeditionId, key);

  async function played(player: Player, play: (board: ServerWorld) => void) {
    const board = await held(player);
    play(board);
    exploreCells(board.map, parseCoordinateKey(TREE), parseCoordinateKey(FREE));
    await storeHeroOn(kit.db, player, board, parseCoordinateKey(BESIDE_GATE));
  }

  async function heroInSilesia(): Promise<Player> {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(world, userId, heroId, 'silesia');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const { boardId } = (await world.snapshot(userId, heroId)) as ClientWorldSnapshot;
    return { userId, heroId, expeditionId, boardId };
  }

  async function facesAt({ userId, heroId }: Player, cell: string) {
    const fresh = new WorldService(kit.db, kit.heroes);
    const { tokens } = (await fresh.snapshot(userId, heroId)) as ClientWorldSnapshot;
    return tokens
      .filter(({ coordinates: at }) => `${at.columnIndex}:${at.rowIndex}` === cell)
      .map(({ face }) => face);
  }

  async function enter({ userId, heroId }: Player, boardId: string, gate: string) {
    const { revision, state } = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    const type = 'WORLD_INTERACT';
    const payload = {
      toolId: `${heroId}:hand:weapon`,
      targetId: `${boardId}:${gate}`,
      action: 'ENTER',
    };
    return world.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: revision,
      command: { type, payload: { heroId, ...onHeldMap(type, payload, state) } },
    });
  }

  const flipTree = ({ map }: ServerWorld) => flipToken(map, `${map.id}:${TREE}`);

  function layBoulders({ map }: ServerWorld, count: number): string[] {
    return Array.from({ length: count }, () => {
      const placed = croupierOf(map).placeNewToken(map, parseCoordinateKey(FREE), (id) =>
        HexObjectFactory.create(id, 'boulder'),
      );
      if (placed.kind === 'REFUSED') throw new Error('REFUSED');
      return placed.token.id;
    });
  }

  it('REQ-TS-012 a drawn tree keeps its back over saves and a trip to the camp', async () => {
    const player = await heroInSilesia();
    await played(player, (board) => {
      expect(flipTree(board)).toEqual({ kind: 'FLIPPED', face: 'BACK' });
    });
    const document = await documentOf(player, DRAWN);
    expect(JSON.parse(document!)).toMatchObject({
      format: 'drawn-tokens-v3',
      boards: { [player.boardId]: [{ state: { twoSided: { activeFace: 'BACK' } } }] },
    });

    await played(player, () => undefined);
    const left = await enter(player, player.boardId, SILESIA_GATE);
    expect(left).toMatchObject({ result: 'applied', travel: { locationKey: 'camping' } });
    const back = await enter(player, left.hero!.mapId, CAMP_GATE);

    expect(back).toMatchObject({ result: 'applied', hero: { mapId: player.boardId } });
    expect(await facesAt(player, TREE)).toEqual(['BACK']);
    expect(await documentOf(player, DRAWN)).toBe(document);
  });

  it('REQ-TS-012 a drawn tree that turns back leaves no record', async () => {
    const player = await heroInSilesia();
    await played(player, flipTree);

    await played(player, flipTree);

    expect(JSON.parse((await documentOf(player, DRAWN))!)).toEqual({
      format: 'drawn-tokens-v3',
      boards: {},
    });
    expect(await facesAt(player, TREE)).toEqual(['FRONT']);
  });

  it('REQ-TS-008 REQ-TS-012 played boulders keep mixed faces in one stack', async () => {
    const player = await heroInSilesia();
    await played(player, (board) => {
      const boulders = layBoulders(board, 5);
      flipToken(board.map, boulders[4]);
    });
    const document = await documentOf(player, PLACED);

    for (let cycle = 0; cycle < 2; cycle += 1) await played(player, () => undefined);

    expect(await facesAt(player, FREE)).toEqual(['FRONT', 'FRONT', 'FRONT', 'FRONT', 'BACK']);
    expect(await documentOf(player, PLACED)).toBe(document);
  });

  it('REQ-TS-012 an older document without a face opens on the front', async () => {
    const player = await heroInSilesia();
    let boulder = '';
    await played(player, (board) => {
      [boulder] = layBoulders(board, 1);
    });
    const saved = (await documentOf(player, PLACED))!;
    const old = saved.replace(',"twoSided":{"activeFace":"FRONT"}', '');
    expect(old).not.toBe(saved);
    expect(old).not.toContain('twoSided');
    await kit.db.transaction((tx) => writeServerDocument(tx, player.expeditionId, PLACED, old));

    const { map } = await held(player);

    expect(tokenOnBoard(map, boulder)).toEqual(HexObjectFactory.create(boulder, 'boulder'));
  });
});
