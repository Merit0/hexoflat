import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import type { ServerWorld } from '@hexoflat/engine';
import type { TBackOutcome } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import type * as BackPools from '@hexoflat/engine/content/back-pools.content';
import type * as Catalogue from '@hexoflat/engine/content/boards/board-catalogue';
import type * as ContentMap from '@hexoflat/engine/content/content-map';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import type { THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { hexDistance, parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { outcomeOf } from '@hexoflat/engine/world/back-outcome';
import { writeOutcome } from '@hexoflat/engine/world/back-outcome-test-setup';
import {
  COIN_BOULDER,
  EMPTY,
  HOLLOW_BOULDER,
  shows,
} from '@hexoflat/engine/world/back-pool-test-setup';
import type * as EnabledTokenKinds from '@hexoflat/engine/world/enabled-token-kinds';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { croupierOf } from '@hexoflat/engine/world/game-boards';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { tokenCellOf, tokenOnBoard, tokensOnBoard } from '@hexoflat/engine/world/token-commands';
import { flipToken } from '@hexoflat/engine/world/token-flip';
import { ensureExpedition, readServerDocument } from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import { onHeldMap, placeHeroIn, readStoredWorld, storeHeroOn } from './world-test-support';
import { WorldService } from './world.service';

vi.mock('@hexoflat/engine/content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithPools } = await import('@hexoflat/engine/world/back-pool-test-setup');
  return { ...original, CONTENT: contentWithPools(original.CONTENT) };
});
vi.mock('@hexoflat/engine/content/back-pools.content', async (importOriginal) => {
  const { TEST_POOLS } = await import('@hexoflat/engine/world/back-pool-test-setup');
  return { ...(await importOriginal<typeof BackPools>()), BACK_POOLS: TEST_POOLS };
});
vi.mock('@hexoflat/engine/world/enabled-token-kinds', async (importOriginal) => {
  const { kindsWithPools } = await import('@hexoflat/engine/world/back-pool-test-setup');
  return kindsWithPools(await importOriginal<typeof EnabledTokenKinds>());
});
vi.mock('@hexoflat/engine/content/boards/board-catalogue', async (importOriginal) => {
  const original = await importOriginal<typeof Catalogue>();
  const { staticRecipe } = await import('@hexoflat/engine/content/boards/recipes/static-recipe');
  const { StaticBoardDrawingSchema } = await import('@hexoflat/engine/content/boards/schemas');
  const { formatBoardRow, parseBoardRows } = await import('@hexoflat/engine/boards/board-rows');
  const { SILESIA_BOARD } = await import('@hexoflat/engine/content/boards/static/silesia');
  const { silesia } = original.BOARD_CATALOGUE;
  const grid = parseBoardRows(SILESIA_BOARD.rows);
  grid[4][7] = '9';
  const drawing = StaticBoardDrawingSchema.parse({
    ...SILESIA_BOARD,
    legend: { ...SILESIA_BOARD.legend, 9: { hexobjectKey: 'test-coin-boulder', instances: 5 } },
    rows: grid.map(formatBoardRow),
  });
  const stacked = { ...silesia, drawing, recipe: staticRecipe(drawing) };
  return { ...original, BOARD_CATALOGUE: { ...original.BOARD_CATALOGUE, silesia: stacked } };
});

const STACK = '7:4';
const BESIDE_STACK = '8:4';
const TREE = '5:5';
const BESIDE_TREE = '4:5';
const FREE = '4:8';
const SCHEME = { construction: { delveProfileId: 'silesia-cave-north' } };
const DRAWN = 'srv-drawn-tokens';
const PLACED = 'srv-placement';

type Player = { userId: string; heroId: string; expeditionId: string; boardId: string };
type Act = { targetId: string; action: 'TAKE' | 'ENTER'; commandId?: string };

describe.skipIf(!inject('dbAvailable'))('REQ-TS-050 a drawn outcome (real Postgres)', () => {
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
  const documentsOf = async ({ expeditionId }: Player) => [
    await readServerDocument(kit.db, expeditionId, DRAWN),
    await readServerDocument(kit.db, expeditionId, PLACED),
  ];

  async function played(player: Player, beside: string, play: (board: ServerWorld) => void) {
    const board = await held(player);
    play(board);
    exploreCells(board.map, ...[STACK, TREE, FREE].map(parseCoordinateKey));
    await storeHeroOn(kit.db, player, board, parseCoordinateKey(beside));
  }

  async function heroInSilesia(): Promise<Player> {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(world, userId, heroId, 'silesia');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const { boardId } = (await world.snapshot(userId, heroId)) as ClientWorldSnapshot;
    return { userId, heroId, expeditionId, boardId };
  }

  const flip = ({ map, worldSeed }: ServerWorld, id: string) =>
    expect(flipToken(map, id, worldSeed)).toMatchObject({ kind: 'FLIPPED' });

  const sidesOf = async (player: Player, ids: readonly string[]) => {
    const { map } = await held(player);
    return ids.map((id) => tokenOnBoard(map, id)?.twoSided);
  };

  function lay({ map }: ServerWorld, kind: THexobjectKey): string {
    const placed = croupierOf(map).placeNewToken(map, parseCoordinateKey(FREE), (id) =>
      HexObjectFactory.create(id, kind),
    );
    if (placed.kind === 'REFUSED') throw new Error('REFUSED');
    return placed.token.id;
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

  async function served({ userId, heroId }: Player) {
    const fresh = new WorldService(kit.db, kit.heroes);
    return (await fresh.snapshot(userId, heroId)) as ClientWorldSnapshot;
  }

  const slotsOf = ({ boardId }: Player) =>
    [0, 1, 2, 3, 4].map((slot) => `${boardId}:${STACK}${slot ? `#${slot}` : ''}`);

  it('REQ-TS-047 the turned top of five drawn boulders is taken once and stays away', async () => {
    const player = await heroInSilesia();
    const boulders = slotsOf(player);
    const top = boulders[4];
    await played(player, BESIDE_STACK, (board) => flip(board, top));
    expect((await served(player)).tokens.find(({ id }) => id === top)).toMatchObject({
      kind: COIN_BOULDER,
      face: 'BACK',
      activeKind: 'coins',
    });
    const command: Act = { targetId: top, action: 'TAKE', commandId: randomUUID() };

    expect(await act(player, command)).toMatchObject({ result: 'applied' });
    expect(await act(player, command)).toMatchObject({ replayed: true });
    expect(await act(player, { targetId: top, action: 'TAKE' })).toMatchObject({ code: 'HIDDEN' });

    expect(await coinsOf(player)).toBe(1);
    const left = (await served(player)).tokens.filter(({ kind }) => kind === COIN_BOULDER);
    expect(left.map(({ id }) => id)).toEqual(boulders.slice(0, 4));
    expect(await sidesOf(player, boulders)).toEqual([
      ...Array.from({ length: 4 }, () => ({ activeFace: 'FRONT' })),
      undefined,
    ]);
  });

  it('REQ-TS-038 REQ-TS-040 drawn and played outcomes survive saves on both faces', async () => {
    const player = await heroInSilesia();
    const [, , , , top] = slotsOf(player);
    let ids: string[] = [];
    let drawn: (TBackOutcome | null)[] = [];
    await played(player, BESIDE_STACK, (board) => {
      ids = [top, lay(board, HOLLOW_BOULDER)];
      drawn = ids.map((id) => outcomeOf(tokenOnBoard(board.map, id)!, board.worldSeed));
    });
    expect(drawn).toEqual([shows('coins'), EMPTY]);

    await played(player, BESIDE_STACK, (board) => {
      for (const id of ids) flip(board, id);
      flip(board, top);
    });
    const documents = await documentsOf(player);
    for (let cycle = 0; cycle < 3; cycle += 1) await played(player, BESIDE_STACK, () => undefined);

    expect(await documentsOf(player)).toEqual(documents);
    expect(await sidesOf(player, ids)).toEqual([
      { activeFace: 'FRONT', outcome: shows('coins') },
      { activeFace: 'BACK', outcome: EMPTY },
    ]);
    const { tokens } = await served(player);
    expect(tokens.find(({ id }) => id === top)).not.toHaveProperty('activeKind');
    expect(tokens.find(({ id }) => id === ids[1])).toMatchObject({ activeKind: null, options: [] });
    expect(JSON.stringify(tokens)).not.toMatch(/outcome|coins/);
  });

  it('REQ-TS-039 REQ-TS-050 a played boulder keeps the outcome that the server seed gives', async () => {
    const player = await heroInSilesia();
    let boulder = '';
    let first: TBackOutcome | null = null;
    await played(player, BESIDE_STACK, (board) => {
      boulder = lay(board, 'boulder');
      first = outcomeOf(tokenOnBoard(board.map, boulder)!, board.worldSeed);
    });
    const { map, worldSeed } = await held(player);
    expect(outcomeOf(tokenOnBoard(map, boulder)!, worldSeed)).toEqual(first);
    expect(JSON.stringify(await served(player))).not.toContain(worldSeed);

    await played(player, BESIDE_STACK, (board) => flip(board, boulder));

    expect(await sidesOf(player, [boulder])).toMatchObject([
      { activeFace: 'BACK', outcome: first },
    ]);
  });

  it('REQ-TS-050 a played collectible outcome is loaded and served', async () => {
    const player = await heroInSilesia();
    let boulder = '';
    await played(player, BESIDE_STACK, (board) => {
      boulder = lay(board, 'boulder');
      writeOutcome(board, boulder, shows('sword'), 'BACK');
    });

    expect(await sidesOf(player, [boulder])).toEqual([
      { activeFace: 'BACK', outcome: shows('sword') },
    ]);
    expect((await served(player)).tokens.find(({ id }) => id === boulder)).toMatchObject({
      kind: 'boulder',
      activeKind: 'sword',
    });
  });

  it('REQ-TS-048 the hero enters the cave of a tree twice and the tree keeps it', async () => {
    const player = await heroInSilesia();
    const tree = `${player.boardId}:${TREE}`;
    await played(player, BESIDE_TREE, (board) => {
      flip(board, tree);
      const token = tokenOnBoard(board.map, tree)!;
      const twoSided = { ...token.twoSided!, back: SCHEME };
      croupierOf(board.map).changeTokenState(board.map, tree, { ...token, twoSided });
    });
    const sides = { activeFace: 'BACK', outcome: shows('cave-entrance'), back: SCHEME };
    expect(await sidesOf(player, [tree])).toEqual([sides]);
    expect(JSON.stringify(await served(player))).not.toMatch(/silesia-cave-north/);

    for (let visit = 0; visit < 2; visit += 1) {
      const entered = await act(player, { targetId: tree, action: 'ENTER' });
      expect(entered).toMatchObject({ result: 'applied', travel: { locationKey: 'cave' } });
      const caveId = entered.hero!.mapId;
      const cave = await readStoredWorld(kit.db, player.expeditionId, caveId);
      expect(cave.descriptor).toMatchObject({ kind: 'RECIPE', recipeId: 'delve-small-cave' });
      const exit = tokensOnBoard(cave.map).find(
        ({ hexobjectKey }) => hexobjectKey === 'cave-exit',
      )!;
      const at = tokenCellOf(cave.map, exit.id)!.coordinates;
      const hero = (await served(player)).tokens.find(({ kind }) => kind === 'hero')!;
      expect(hexDistance(hero.coordinates, at)).toBe(1);
      const left = await act(player, { targetId: exit.id, action: 'ENTER' });
      expect(left).toMatchObject({ result: 'applied', hero: { mapId: player.boardId } });
      expect(await sidesOf(player, [tree])).toEqual([sides]);
    }
  });
});
