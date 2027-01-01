import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import type { ServerWorld } from '@hexoflat/engine';
import type * as ContentMap from '@hexoflat/engine/content/content-map';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import type * as EnabledTokenKinds from '@hexoflat/engine/world/enabled-token-kinds';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { croupierOf } from '@hexoflat/engine/world/game-boards';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { tokenOnBoard } from '@hexoflat/engine/world/token-commands';
import { flipToken } from '@hexoflat/engine/world/token-flip';
import { ensureExpedition } from '../expedition/expedition-store';
import { loadAggregatesForUpdate, saveAggregate } from '../player/aggregate-store';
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

const FREE = '4:4';
const BESIDE_FREE = '3:4';
const TREE = '5:5';
const BESIDE_TREE = '4:5';

type Player = { userId: string; heroId: string; expeditionId: string; boardId: string };
type Act = { targetId: string; action: 'TAKE' | 'ENTER'; commandId?: string };

describe.skipIf(!inject('dbAvailable'))('REQ-TS-030 a back in play (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  async function heroBeside(at: string, play: (board: ServerWorld) => void): Promise<Player> {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(world, userId, heroId, 'silesia');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const { boardId } = (await world.snapshot(userId, heroId)) as ClientWorldSnapshot;
    const board = await readStoredWorld(kit.db, expeditionId, boardId);
    play(board);
    exploreCells(board.map, parseCoordinateKey(TREE), parseCoordinateKey(FREE));
    await storeHeroOn(kit.db, { heroId, expeditionId }, board, parseCoordinateKey(at));
    return { userId, heroId, expeditionId, boardId };
  }

  function layBoulders({ map }: ServerWorld, count: number): string[] {
    return Array.from({ length: count }, () => {
      const placed = croupierOf(map).placeNewToken(map, parseCoordinateKey(FREE), (id) =>
        HexObjectFactory.create(id, 'boulder'),
      );
      if (placed.kind === 'REFUSED') throw new Error('REFUSED');
      return placed.token.id;
    });
  }

  async function turnedStack(count = 5) {
    let boulders: string[] = [];
    const player = await heroBeside(BESIDE_FREE, (board) => {
      boulders = layBoulders(board, count);
      flipToken(board.map, boulders[count - 1]);
    });
    return { player, boulders, top: boulders[count - 1] };
  }

  const stateOf = async ({ userId, heroId }: Player) =>
    (await kit.service.snapshot(userId, heroId)).aggregates;

  async function coinsOf(player: Player): Promise<number> {
    const { state } = (await stateOf(player)).inventory!;
    const { bag } = state as { bag: ({ key: string; amount: number } | null)[] };
    return bag.reduce((sum, item) => sum + (item?.key === 'coins' ? item.amount : 0), 0);
  }

  async function act(player: Player, { targetId, action, commandId = randomUUID() }: Act) {
    const { heroId, userId } = player;
    const { revision, state } = (await stateOf(player)).progress!;
    const type = 'WORLD_INTERACT';
    const payload = { toolId: `${heroId}:hand:weapon`, targetId, action };
    return world.execute(userId, {
      commandId,
      heroId,
      aggregate: 'progress',
      expectedRevision: revision,
      command: { type, payload: { heroId, ...onHeldMap(type, payload, state) } },
    });
  }

  async function tokensAt({ userId, heroId }: Player, cell: string) {
    const fresh = new WorldService(kit.db, kit.heroes);
    const { tokens } = (await fresh.snapshot(userId, heroId)) as ClientWorldSnapshot;
    return tokens.filter(({ coordinates: at }) => `${at.columnIndex}:${at.rowIndex}` === cell);
  }

  it('REQ-TS-023 REQ-TS-027 the turned top of five is taken once and stays away', async () => {
    const { player, boulders, top } = await turnedStack();
    const shown = (await tokensAt(player, FREE)).at(-1);
    expect(shown).toMatchObject({ id: top, kind: 'boulder', face: 'BACK', activeKind: 'coins' });
    expect(shown?.options.map(({ action }) => action)).toContain('TAKE');
    const command: Act = { targetId: top, action: 'TAKE', commandId: randomUUID() };

    const taken = await act(player, command);

    expect(taken).toMatchObject({ result: 'applied', touched: [{ locationKey: 'silesia' }] });
    const { tokens } = (taken as { touched: { world: ClientWorldSnapshot }[] }).touched[0].world;
    expect(tokens.map(({ id }) => id)).not.toContain(top);
    expect(await coinsOf(player)).toBe(1);

    expect(await act(player, command)).toMatchObject({ replayed: true });
    expect(await act(player, { targetId: top, action: 'TAKE' })).toMatchObject({
      result: 'rejected',
      code: 'HIDDEN',
    });

    const left = await tokensAt(player, FREE);
    expect(left.map(({ id }) => id)).toEqual(boulders.slice(0, 4));
    expect(left.map(({ face }) => face)).toEqual(Array(4).fill('FRONT'));
    expect(await coinsOf(player)).toBe(1);
  });

  it('REQ-TS-031 a refusal for want of Will writes no board, bag or Will', async () => {
    const { player, boulders, top } = await turnedStack(2);
    await kit.db.transaction(async (tx) => {
      const { progress } = await loadAggregatesForUpdate(tx, player.heroId, ['progress']);
      const state: ProgressState = structuredClone(progress!.state);
      state.knowledge.current = 0;
      await saveAggregate(tx, player.heroId, 'progress', progress!.revision, state);
    });
    const before = await stateOf(player);

    const refused = await act(player, { targetId: top, action: 'TAKE' });

    expect(refused).toMatchObject({ result: 'rejected', code: 'INSUFFICIENT_WILL' });
    expect(await stateOf(player)).toEqual(before);
    expect((await tokensAt(player, FREE)).map(({ id }) => id)).toEqual(boulders);
  });

  it('REQ-TS-021 a front and a covered boulder refuse TAKE', async () => {
    const { player, boulders } = await turnedStack(2);
    expect(await act(player, { targetId: boulders[0], action: 'TAKE' })).toMatchObject({
      code: 'TOKEN_COVERED',
    });
    const front = await heroBeside(BESIDE_FREE, (board) => layBoulders(board, 1));
    expect(await act(front, { targetId: 'play:t1', action: 'TAKE' })).toMatchObject({
      code: 'INVALID_ACTION',
    });
  });

  it('REQ-TS-024 a cave on the back of a drawn tree is entered and the tree stays', async () => {
    const back = { construction: { delveProfileId: 'silesia-cave-north' } };
    const player = await heroBeside(BESIDE_TREE, ({ map }) => {
      const tree = tokenOnBoard(map, `${map.id}:${TREE}`)!;
      const twoSided = { activeFace: 'BACK' as const, back };
      croupierOf(map).changeTokenState(map, tree.id, { ...tree, twoSided });
    });
    const id = `${player.boardId}:${TREE}`;
    const shown = await tokensAt(player, TREE);
    expect(shown).toMatchObject([{ id, activeKind: 'cave-entrance' }]);
    expect(JSON.stringify(shown)).not.toMatch(/silesia-cave-north|twoSided/);

    const entered = await act(player, { targetId: id, action: 'ENTER' });

    expect(entered).toMatchObject({ result: 'applied', travel: { locationKey: 'cave' } });
    const { map } = await readStoredWorld(kit.db, player.expeditionId, player.boardId);
    expect(tokenOnBoard(map, id)?.twoSided).toEqual({ activeFace: 'BACK', back });
  });
});
