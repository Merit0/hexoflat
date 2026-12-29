import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import type { ServerWorld } from '@hexoflat/engine';
import type * as BackPools from '@hexoflat/engine/content/back-pools.content';
import type * as ContentMap from '@hexoflat/engine/content/content-map';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import type { THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import {
  CAVE_ROCK,
  HOLLOW_TREE,
  PINE,
} from '@hexoflat/engine/token-interaction/harvest-content-test-setup';
import { holdTool } from '@hexoflat/engine/token-interaction/harvest-test-setup';
import type { TokenAction } from '@hexoflat/engine/enums/hex-action-type';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { writeOutcome } from '@hexoflat/engine/world/back-outcome-test-setup';
import { COIN_ROCK, EMPTY, HOLLOW_ROCK, shows } from '@hexoflat/engine/world/back-pool-test-setup';
import type * as EnabledTokenKinds from '@hexoflat/engine/world/enabled-token-kinds';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { croupierOf } from '@hexoflat/engine/world/game-boards';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { tokenCellOf, tokenOnBoard, tokensOnBoard } from '@hexoflat/engine/world/token-commands';
import { ensureExpedition, readServerDocument } from '../expedition/expedition-store';
import { loadAggregatesForUpdate, saveAggregate } from '../player/aggregate-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import { onHeldMap, placeHeroIn, readStoredWorld, storeHeroOn } from './world-test-support';
import { WorldService } from './world.service';

vi.mock('@hexoflat/engine/content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithHarvest } =
    await import('@hexoflat/engine/token-interaction/harvest-content-test-setup');
  return { ...original, CONTENT: contentWithHarvest(original.CONTENT) };
});
vi.mock('@hexoflat/engine/content/back-pools.content', async (importOriginal) => {
  const { TEST_POOLS } = await import('@hexoflat/engine/world/back-pool-test-setup');
  return { ...(await importOriginal<typeof BackPools>()), BACK_POOLS: TEST_POOLS };
});
vi.mock('@hexoflat/engine/world/enabled-token-kinds', async (importOriginal) => {
  const { kindsWithHarvest } =
    await import('@hexoflat/engine/token-interaction/harvest-content-test-setup');
  return kindsWithHarvest(await importOriginal<typeof EnabledTokenKinds>());
});

const CELL = '7:4';
const BESIDE = '8:4';
const FIELD: Spot = { location: 'silesia', cell: CELL, beside: BESIDE };
const CAMP: Spot = { location: 'camping', cell: '7:6', beside: '7:5' };
const TREE = '5:5';
const BESIDE_TREE = '4:5';
const SCHEME = { construction: { delveProfileId: 'silesia-cave-north' } };

interface Player {
  userId: string;
  heroId: string;
  expeditionId: string;
  boardId: string;
  axe: string;
  pickaxe: string;
}
interface Act {
  targetId: string;
  action: `${TokenAction}`;
  toolId?: string;
  commandId?: string;
  expectedRevision?: number;
}
interface Spot {
  location: LocationKey;
  cell: string;
  beside: string;
}
type Served = ClientWorldSnapshot['tokens'][number];

describe.skipIf(!inject('dbAvailable'))('REQ-RT-014 a harvest in play (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  const stateOf = async ({ userId, heroId }: Player) =>
    (await kit.service.snapshot(userId, heroId)).aggregates;
  const willOf = async (player: Player) =>
    ((await stateOf(player)).progress!.state as { knowledge: { current: number } }).knowledge
      .current;
  const boardOf = ({ expeditionId, boardId }: Player) =>
    readStoredWorld(kit.db, expeditionId, boardId);

  async function giveTools(heroId: string) {
    return kit.db.transaction(async (tx) => {
      const { inventory } = await loadAggregatesForUpdate(tx, heroId, ['inventory']);
      const state: InventoryState = structuredClone(inventory!.state);
      const axe = holdTool(state, 'axe', 'weapon');
      const pickaxe = holdTool(state, 'pickaxe', 'shield');
      await saveAggregate(tx, heroId, 'inventory', inventory!.revision, state);
      return { axe, pickaxe };
    });
  }

  async function emptyHands(player: Player): Promise<void> {
    await kit.db.transaction(async (tx) => {
      const { inventory } = await loadAggregatesForUpdate(tx, player.heroId, ['inventory']);
      const state: InventoryState = structuredClone(inventory!.state);
      state.equip.weapon = null;
      state.equip.shield = null;
      await saveAggregate(tx, player.heroId, 'inventory', inventory!.revision, state);
    });
  }

  async function setWill(player: Player, will: number): Promise<void> {
    await kit.db.transaction(async (tx) => {
      const { progress } = await loadAggregatesForUpdate(tx, player.heroId, ['progress']);
      const state = structuredClone(progress!.state);
      state.knowledge.current = will;
      await saveAggregate(tx, player.heroId, 'progress', progress!.revision, state);
    });
  }

  function lay({ map }: ServerWorld, kind: THexobjectKey, count: number, cell: string): string[] {
    return Array.from({ length: count }, () => {
      const placed = croupierOf(map).placeNewToken(map, parseCoordinateKey(cell), (id) =>
        HexObjectFactory.create(id, kind),
      );
      if (placed.kind === 'REFUSED') throw new Error('REFUSED');
      return placed.token.id;
    });
  }

  async function heroBeside(
    at: string,
    play: (board: ServerWorld) => void,
    location: LocationKey = 'silesia',
  ): Promise<Player> {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(world, userId, heroId, location);
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const { boardId } = (await world.snapshot(userId, heroId)) as ClientWorldSnapshot;
    const tools = await giveTools(heroId);
    const board = await readStoredWorld(kit.db, expeditionId, boardId);
    play(board);
    if (location === 'silesia')
      exploreCells(board.map, parseCoordinateKey(TREE), parseCoordinateKey(CELL));
    await storeHeroOn(kit.db, { heroId, expeditionId }, board, parseCoordinateKey(at));
    return { userId, heroId, expeditionId, boardId, ...tools };
  }

  async function heroAtPile(kind: THexobjectKey, count: number, spot: Spot = FIELD) {
    let ids: string[] = [];
    const laid = (board: ServerWorld) => {
      ids = lay(board, kind, count, spot.cell);
    };
    const player = await heroBeside(spot.beside, laid, spot.location);
    return { player, ids, top: ids[count - 1] };
  }

  async function act(player: Player, { commandId = randomUUID(), ...sent }: Act) {
    const { heroId, userId } = player;
    const { revision, state } = (await stateOf(player)).progress!;
    const type = 'WORLD_INTERACT';
    const { targetId, action, toolId = `${heroId}:hand:weapon` } = sent;
    const payload = { toolId, targetId, action };
    return world.execute(userId, {
      commandId,
      heroId,
      aggregate: 'progress',
      expectedRevision: sent.expectedRevision ?? revision,
      command: { type, payload: { heroId, ...onHeldMap(type, payload, state) } },
    });
  }
  const mine = (player: Player, targetId: string, more: Partial<Act> = {}) =>
    act(player, { targetId, action: 'MINE', toolId: player.pickaxe, ...more });
  const cut = (player: Player, targetId: string) =>
    act(player, { targetId, action: 'CUT', toolId: player.axe });

  async function served({ userId, heroId }: Player): Promise<Served[]> {
    const fresh = new WorldService(kit.db, kit.heroes);
    return ((await fresh.snapshot(userId, heroId)) as ClientWorldSnapshot).tokens;
  }
  const at = (tokens: readonly Served[], cell: string) =>
    tokens.filter(({ coordinates: c }) => `${c.columnIndex}:${c.rowIndex}` === cell);
  const touchedTokens = (response: unknown) =>
    (response as { touched: { world: ClientWorldSnapshot }[] }).touched[0].world.tokens;
  const harvestsIn = ({ events }: { events: { type: string }[] }) =>
    events.filter(({ type }) => type === 'RESOURCE_HARVESTED');

  async function coinsOf(player: Player): Promise<number> {
    const { bag } = (await stateOf(player)).inventory!.state as InventoryState;
    return bag.reduce((sum, item) => sum + (item?.key === 'coins' ? item.amount : 0), 0);
  }

  it('REQ-RT-011 REQ-RT-018 five rocks: one MINE, one TAKE, four rocks after a reload', async () => {
    const { player, ids, top } = await heroAtPile(COIN_ROCK, 5);
    const will = await willOf(player);

    const mined = await mine(player, top);

    expect(mined).toMatchObject({ result: 'applied' });
    expect(await willOf(player)).toBe(will - 2);
    const stack = at(touchedTokens(mined), CELL);
    expect(stack.map(({ id }) => id)).toEqual(ids);
    expect(stack.at(-1)).toMatchObject({ kind: COIN_ROCK, face: 'BACK', activeKind: 'coins' });
    expect(stack.at(-1)?.options.map(({ action }) => action)).not.toContain('MINE');
    expect(JSON.stringify(stack.slice(0, 4))).not.toMatch(/activeKind|outcome|coins/);
    expect((mined as { tokenEvents: unknown }).tokenEvents).toMatchObject([
      { type: 'TOKEN_STATE_CHANGED', payload: { tokenId: top } },
    ]);
    expect(await coinsOf(player)).toBe(0);
    expect(await mine(player, ids[3])).toMatchObject({ code: 'TOKEN_COVERED' });

    await emptyHands(player);
    const taken = await act(player, { targetId: top, action: 'TAKE' });

    expect(taken).toMatchObject({ result: 'applied' });
    expect(await coinsOf(player)).toBe(1);
    const left = at(await served(player), CELL);
    expect(left.map(({ id, face }) => [id, face])).toEqual(
      ids.slice(0, 4).map((id) => [id, 'FRONT']),
    );
  });

  it('REQ-RT-010 REQ-RT-018 an empty rock goes, the answer names it and offers the next', async () => {
    const { player, ids, top } = await heroAtPile(HOLLOW_ROCK, 5);
    const will = await willOf(player);

    const mined = await mine(player, top);

    expect(harvestsIn(mined)).toMatchObject([{ payload: { tokenId: top, outcome: EMPTY } }]);
    expect((mined as { tokenEvents: unknown }).tokenEvents).toMatchObject([
      { type: 'TOKEN_REMOVED', payload: { tokenId: top } },
    ]);
    const stack = at(touchedTokens(mined), CELL);
    expect(stack.map(({ id }) => id)).toEqual(ids.slice(0, 4));
    expect(stack.at(-1)?.options).toEqual([{ toolId: player.pickaxe, action: 'MINE' }]);
    expect(await willOf(player)).toBe(will - 2);
    expect(await coinsOf(player)).toBe(0);
    expect(at(await served(player), CELL)).toEqual(stack);
  });

  it('REQ-RT-012 a repeated command answers from the journal and charges nothing', async () => {
    const { player, ids, top } = await heroAtPile(HOLLOW_ROCK, 3);
    const command = {
      commandId: randomUUID(),
      expectedRevision: (await stateOf(player)).progress!.revision,
    };
    const answers = await Promise.all([mine(player, top, command), mine(player, top, command)]);
    const saved = await stateOf(player);

    expect(answers.map(({ result }) => result)).toEqual(['applied', 'applied']);
    expect(answers.filter(({ replayed }) => replayed)).toHaveLength(1);
    expect(harvestsIn(answers[0])).toEqual(harvestsIn(answers[1]));
    expect(await mine(player, top, command)).toMatchObject({ replayed: true });
    expect(await mine(player, top)).toMatchObject({ result: 'rejected', code: 'HIDDEN' });
    expect(await mine(player, ids[1], { expectedRevision: 0 })).toMatchObject({
      result: 'conflict',
    });
    expect(await stateOf(player)).toEqual(saved);
    expect(at(await served(player), CELL).map(({ id }) => id)).toEqual(ids.slice(0, 2));
  });

  it('REQ-RT-004 REQ-RT-013 refusals write no board, Will or bag', async () => {
    const { player, ids, top } = await heroAtPile(COIN_ROCK, 2);
    await setWill(player, 1);
    const before = [await stateOf(player), await served(player)];

    expect(await mine(player, top)).toMatchObject({ code: 'INSUFFICIENT_WILL' });
    expect(await mine(player, top, { toolId: player.axe })).toMatchObject({
      code: 'INVALID_ACTION',
    });
    expect(await mine(player, top, { toolId: 'none' })).toMatchObject({ code: 'INVALID_ACTION' });
    expect(await mine(player, ids[0])).toMatchObject({ code: 'TOKEN_COVERED' });
    const far = `${player.boardId}:${TREE}`;
    expect(await cut(player, far)).toMatchObject({ code: 'NOT_ADJACENT' });

    expect([await stateOf(player), await served(player)]).toEqual(before);
  });

  it.each([
    { kind: PINE, count: 1, action: 'CUT', tool: 'axe' },
    { kind: COIN_ROCK, count: 5, action: 'MINE', tool: 'pickaxe' },
  ] as const)(
    'REQ-RT-042 REQ-RT-043 the camp offers no $action and refuses a direct one whole',
    async ({ kind, count, action, tool }) => {
      const { player, top } = await heroAtPile(kind, count, CAMP);
      const documents = () =>
        kit.db.transaction(async (tx) => [
          await readServerDocument(tx, player.expeditionId, 'srv-placement'),
          await readServerDocument(tx, player.expeditionId, 'srv-drawn-tokens'),
        ]);
      const before = [await stateOf(player), await documents(), await served(player)];
      const pile = at(await served(player), CAMP.cell);
      expect(pile).toHaveLength(count);
      expect(pile.flatMap(({ options }) => options)).toEqual([]);

      const refused = await act(player, { targetId: top, action, toolId: player[tool] });

      expect(refused).toMatchObject({ result: 'rejected', code: 'INVALID_ACTION' });
      expect(harvestsIn(refused as { events: { type: string }[] })).toEqual([]);
      expect([await stateOf(player), await documents(), await served(player)]).toEqual(before);
    },
  );

  it('REQ-RT-039 REQ-RT-041 REQ-RT-044 five MINE cost 10 Will and leave tool and save clean', async () => {
    const { player, ids } = await heroAtPile(HOLLOW_ROCK, 5);
    const first = await stateOf(player);
    const will = await willOf(player);

    for (const id of [...ids].reverse())
      expect(await mine(player, id)).toMatchObject({ result: 'applied' });

    expect(await willOf(player)).toBe(will - 10);
    expect((await stateOf(player)).inventory).toEqual(first.inventory);
    const saved = await readServerDocument(kit.db, player.expeditionId, 'srv-placement');
    const sent = JSON.stringify([await stateOf(player), saved]);
    expect(sent).not.toMatch(/regrow|isAvailable|maxAmount|yields|durability|"resource":/);
  });

  it('REQ-RT-001 REQ-RT-014 a pine is cut for 1 Will and its item waits through a trip', async () => {
    const { player, top } = await heroAtPile(PINE, 1);
    const will = await willOf(player);
    expect(await cut(player, top)).toMatchObject({ result: 'applied' });
    expect(await willOf(player)).toBe(will - 1);
    expect(await cut(player, top)).toMatchObject({ code: 'INVALID_ACTION' });

    await placeHeroIn(world, player.userId, player.heroId, 'camping');
    await placeHeroIn(world, player.userId, player.heroId, 'silesia');
    const board = await boardOf(player);
    expect(tokenOnBoard(board.map, top)?.twoSided).toEqual({
      activeFace: 'BACK',
      outcome: shows('coins'),
    });
    await storeHeroOn(kit.db, player, board, parseCoordinateKey(BESIDE));
    await emptyHands(player);

    expect(await act(player, { targetId: top, action: 'TAKE' })).toMatchObject({
      result: 'applied',
    });
    expect(await coinsOf(player)).toBe(1);
    expect(at(await served(player), CELL)).toEqual([]);
  });

  it('REQ-RT-010 REQ-RT-014 a drawn tree with an empty back stays away after a trip', async () => {
    const player = await heroBeside(BESIDE_TREE, (board) =>
      writeOutcome(board, `${board.map.id}:${TREE}`, EMPTY),
    );
    expect(await cut(player, `${player.boardId}:${TREE}`)).toMatchObject({ result: 'applied' });
    expect(at(await served(player), TREE)).toEqual([]);
    await placeHeroIn(world, player.userId, player.heroId, 'camping');
    await placeHeroIn(world, player.userId, player.heroId, 'silesia');
    expect(at(await served(player), TREE)).toEqual([]);
  });

  it('REQ-RT-010 a hollow tree leaves a free cell', async () => {
    const { player, top } = await heroAtPile(HOLLOW_TREE, 1);
    expect(harvestsIn(await cut(player, top))).toMatchObject([{ payload: { action: 'CUT' } }]);
    expect(at(await served(player), CELL)).toEqual([]);
  });

  it('REQ-RT-009 a cave above two rocks is entered and left, and the stack stays', async () => {
    let ids: string[] = [];
    const player = await heroBeside(BESIDE, (board) => {
      ids = lay(board, CAVE_ROCK, 3, CELL);
      writeOutcome(board, ids[2], shows('cave-entrance'));
      const token = tokenOnBoard(board.map, ids[2])!;
      const twoSided = { ...token.twoSided!, back: SCHEME };
      croupierOf(board.map).changeTokenState(board.map, token.id, { ...token, twoSided });
    });
    const mined = await mine(player, ids[2]);
    expect(mined).toMatchObject({ result: 'applied', hero: { mapId: player.boardId } });
    expect(mined).not.toHaveProperty('travel');
    await emptyHands(player);

    const entered = await act(player, { targetId: ids[2], action: 'ENTER' });
    expect(entered).toMatchObject({ result: 'applied', travel: { locationKey: 'cave' } });
    const cave = await readStoredWorld(kit.db, player.expeditionId, entered.hero!.mapId);
    const exit = tokensOnBoard(cave.map).find(({ hexobjectKey }) => hexobjectKey === 'cave-exit')!;
    expect(tokenCellOf(cave.map, exit.id)).not.toBeNull();
    expect(await act(player, { targetId: exit.id, action: 'ENTER' })).toMatchObject({
      result: 'applied',
      hero: { mapId: player.boardId },
    });

    const stack = at(await served(player), CELL);
    expect(stack.map(({ id, face }) => [id, face])).toEqual([
      [ids[0], 'FRONT'],
      [ids[1], 'FRONT'],
      [ids[2], 'BACK'],
    ]);
    expect(stack[2]).toMatchObject({ activeKind: 'cave-entrance' });
  });
});
