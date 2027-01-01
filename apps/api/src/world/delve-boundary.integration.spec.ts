import { randomUUID } from 'node:crypto';
import { describe, expect, inject, it } from 'vitest';
import type { ServerWorld } from '@hexoflat/engine';
import type { THexobject } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { mintItem } from '@hexoflat/engine/inventory/inventory-state';
import { outcomeOf } from '@hexoflat/engine/world/back-outcome';
import { canEnter, HERO_ARRIVAL } from '@hexoflat/engine/world/cell-entry';
import { croupierOf } from '@hexoflat/engine/world/game-boards';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { boardCellsWithTokens, tokensOnBoard } from '@hexoflat/engine/world/token-commands';
import { TokenRegistry } from '@hexoflat/engine/world/token-registry';
import { ensureExpedition, readServerDocument } from '../expedition/expedition-store';
import { loadAggregatesForUpdate, saveAggregate } from '../player/aggregate-store';
import { harvestPlay, type Player } from './harvest-play-kit';
import { saveWorldDocument } from './world-documents';
import { findStoredWorld, onHeldMap, placeHeroIn, storeHeroOn } from './world-test-support';

const { TAKE, ENTER } = EHexActionType;
const DRAW_LIMIT = 2000;
const FREE_SERIAL = 1000;

const wallsOf = ({ map }: ServerWorld) =>
  map.cells
    .filter(({ cellType }) => cellType === 'mountain')
    .map(({ coordinates }) => {
      const stack = TokenRegistry.required(map).stackAt(map, coordinates);
      return { cell: coordinateKey(coordinates), coordinates, stack };
    });
const layoutOf = (world: ServerWorld) =>
  wallsOf(world).map(({ cell, stack }) => [cell, stack.map(({ id, twoSided }) => [id, twoSided])]);

function givesOnlyItems({ worldSeed }: ServerWorld, stack: readonly THexobject[]) {
  return stack.every((token) => {
    const outcome = outcomeOf(token, worldSeed);
    return outcome?.type === 'TOKEN' && outcome.hexobjectKey !== 'cave-entrance';
  });
}

describe.skipIf(!inject('dbAvailable'))('the boundary of a delve (real Postgres)', () => {
  const play = harvestPlay();
  const { kit, world, stateOf, boardOf, act, mine, at, served, emptyHands, giveTools, lay } = play;

  async function heroInDelve(): Promise<Player> {
    const { userId, heroId } = await kit().newPlayer();
    await placeHeroIn(world(), userId, heroId, 'camping');
    await placeHeroIn(world(), userId, heroId, 'cave');
    const expeditionId = await ensureExpedition(kit().db, userId, heroId);
    const { boardId } = (await world().snapshot(userId, heroId)) as ClientWorldSnapshot;
    return { userId, heroId, expeditionId, boardId, ...(await giveTools(heroId)) };
  }

  async function besideItems(player: Player): Promise<string> {
    const board = await boardOf(player);
    const { map } = board;
    const { cell, coordinates } = wallsOf(board).find(({ stack }) => givesOnlyItems(board, stack))!;
    const floor = getHexNeighbors(coordinates).find((near) =>
      canEnter(map.tileAt(near), HERO_ARRIVAL, boardCellsWithTokens(map)),
    )!;
    await storeHeroOn(kit().db, player, board, floor);
    return cell;
  }

  async function mineTop(player: Player, cell: string): Promise<string> {
    const top = at(await served(player), cell).at(-1)!.id;
    const tools = await giveTools(player.heroId);
    expect(await mine({ ...player, ...tools }, top)).toMatchObject({ result: 'applied' });
    await emptyHands(player);
    return top;
  }

  it('REQ-DB-016 REQ-DB-017 REQ-DB-018 REQ-DB-019 the losses of a wall survive each reload', async () => {
    const player = await heroInDelve();
    const start = layoutOf(await boardOf(player));
    expect(start.every(([, tokens]) => tokens.length === 5)).toBe(true);
    const cell = await besideItems(player);
    expect(at(await served(player), cell)).toHaveLength(5);

    for (let left = 4; left >= 0; left -= 1) {
      const top = await mineTop(player, cell);
      const shown = at(await served(player), cell);
      expect(shown).toHaveLength(left + 1);
      expect(shown.at(-1)).toMatchObject({ id: top, face: 'BACK' });
      expect(at(await served(player), cell)).toEqual(shown);

      expect(await act(player, { targetId: top, action: TAKE })).toMatchObject({
        result: 'applied',
      });
      expect(at(await served(player), cell)).toHaveLength(left);
    }

    const after = await boardOf(player);
    const others = ([key]: (typeof start)[number]) => key !== cell;
    expect(layoutOf(after).filter(others)).toEqual(start.filter(others));
    expect(layoutOf(after)).toEqual(layoutOf(await boardOf(player)));
    expect(wallsOf(after).find((wall) => wall.cell === cell)?.stack).toEqual([]);
    const view = (await world().snapshot(player.userId, player.heroId)) as ClientWorldSnapshot;
    expect(view.descriptor).toMatchObject({ params: { boundaryKind: 'boulder' } });
    expect(view.reach.some(({ at: step }) => coordinateKey(step) === cell)).toBe(false);
  });

  async function besideCave(player: Player): Promise<{ cell: string; top: string }> {
    const board = await boardOf(player);
    const { map } = board;
    const { cell, coordinates, floor } = wallsOf(board)
      .map((wall) => ({
        ...wall,
        floor: getHexNeighbors(wall.coordinates).find((near) =>
          canEnter(map.tileAt(near), HERO_ARRIVAL, boardCellsWithTokens(map)),
        ),
      }))
      .find((wall) => wall.floor)!;
    const topOf = () => TokenRegistry.required(map).stackAt(map, coordinates).at(-1)!;
    const showsCave = () => {
      const outcome = outcomeOf(topOf(), board.worldSeed);
      return outcome?.type === 'TOKEN' && outcome.hexobjectKey === 'cave-entrance';
    };
    croupierOf(map).restoreTokenSerial(FREE_SERIAL);
    for (let turn = 0; turn < DRAW_LIMIT && !showsCave(); turn += 1) {
      croupierOf(map).removeToken(map, topOf().id);
      lay(board, 'boulder', 1, cell);
    }
    if (!showsCave()) throw new Error('no boulder shows a cave entrance');
    await storeHeroOn(kit().db, player, board, floor);
    return { cell, top: topOf().id };
  }

  it('REQ-PM-002 REQ-PM-003 REQ-PM-004 REQ-PM-005 REQ-PM-006 a cave entrance in the delve stays closed', async () => {
    const player = await heroInDelve();
    const { cell, top } = await besideCave(player);
    expect(await mineTop(player, cell)).toBe(top);
    const shown = at(await served(player), cell);
    expect(shown).toHaveLength(5);
    expect(shown.at(-1)).toMatchObject({
      id: top,
      face: 'BACK',
      activeKind: 'cave-entrance',
      options: [],
    });
    const before = [await stateOf(player), layoutOf(await boardOf(player))];

    for (const slot of ['weapon', 'shield'])
      expect(
        await act(player, {
          targetId: top,
          action: ENTER,
          toolId: `${player.heroId}:hand:${slot}`,
        }),
      ).toMatchObject({ result: 'rejected', code: 'DIMENSION_RELATION_FORBIDDEN', events: [] });

    expect([await stateOf(player), layoutOf(await boardOf(player))]).toEqual(before);
    expect(at(await served(player), cell)).toEqual(shown);
  });

  async function giveScroll({ heroId }: Player): Promise<string> {
    return kit().db.transaction(async (tx) => {
      const { inventory, progress } = await loadAggregatesForUpdate(tx, heroId, [
        'inventory',
        'progress',
      ]);
      const hands = structuredClone(inventory!.state);
      const scroll = mintItem(hands, 'hero-portal', 10);
      hands.equip.weapon = scroll;
      await saveAggregate(tx, heroId, 'inventory', inventory!.revision, hands);
      const state = structuredClone(progress!.state);
      state.teleport = true;
      state.knowledge.current = 40;
      await saveAggregate(tx, heroId, 'progress', progress!.revision, state);
      return scroll.id;
    });
  }

  async function sendInteract({ userId, heroId }: Player, payload: Record<string, unknown>) {
    const { revision, state } = (await kit().service.snapshot(userId, heroId)).aggregates.progress!;
    const type = 'WORLD_INTERACT';
    return world().execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: revision,
      command: { type, payload: { heroId, ...onHeldMap(type, payload, state) } },
    });
  }

  const viewOf = async ({ userId, heroId }: Player) =>
    (await world().snapshot(userId, heroId)) as ClientWorldSnapshot;

  async function openPortal(player: Player): Promise<void> {
    const toolId = await giveScroll(player);
    const { toolUses } = await viewOf(player);
    const uses = toolUses!.flatMap((use) => ('places' in use ? use.places : []));
    const opened = await sendInteract(player, { action: 'USE', toolId, at: uses[0] });
    expect(opened).toMatchObject({ result: 'applied' });
  }

  it('REQ-DB-016 REQ-DB-018 a trip to the camp by Hero Portal keeps a mined wall', async () => {
    const player = await heroInDelve();
    const cell = await besideItems(player);
    await mineTop(player, cell);
    const mined = layoutOf(await boardOf(player));
    await openPortal(player);
    const { heroId, boardId } = player;
    const view = () => viewOf(player);

    for (const locationKey of ['camping', 'cave']) {
      const { tokens } = await view();
      const targetId = tokens.find(({ kind }) => kind === 'hero-portal-endpoint')!.id;
      const crossed = await act(player, {
        targetId,
        action: ENTER,
        toolId: `${heroId}:hand:shield`,
      });
      expect(crossed).toMatchObject({ result: 'applied', travel: { locationKey } });
    }

    expect((await view()).boardId).toBe(boardId);
    expect(layoutOf(await boardOf(player))).toEqual(mined);
  });

  it('REQ-DB-028 the stacks are in srv-placement and not in the drawn token changes', async () => {
    const player = await heroInDelve();
    const read = (key: string) =>
      kit().db.transaction((tx) => readServerDocument(tx, player.expeditionId, key));
    const walls = wallsOf(await boardOf(player));

    const placement = JSON.parse((await read('srv-placement'))!) as {
      boards: Record<string, Record<string, unknown[]>>;
    };
    const saved = placement.boards[player.boardId];
    for (const { cell } of walls) expect(saved[cell]).toHaveLength(5);
    expect((await read('srv-drawn-tokens')) ?? '').not.toContain(player.boardId);
  });

  it('REQ-TM-057 REQ-TM-066 REQ-TM-070 hero, wall, turned boulder and portal survive a save and a load', async () => {
    const player = await heroInDelve();
    const cell = await besideItems(player);
    const turned = await mineTop(player, cell);
    await openPortal(player);
    const read = async () =>
      (await readServerDocument(kit().db, player.expeditionId, 'srv-placement'))!;
    const raw = await read();
    const board = await boardOf(player);

    await kit().db.transaction((tx) => saveWorldDocument(tx, player.expeditionId, board));

    const { format, boards } = JSON.parse(raw) as {
      format: string;
      boards: Record<string, Record<string, Record<string, unknown>[]>>;
    };
    const saved = Object.values(boards[player.boardId]).flat();
    expect(format).toBe('placement-v5');
    expect(new Set(saved.map(({ hexobjectKey }) => hexobjectKey))).toEqual(
      new Set(['hero', 'boulder', 'cave-exit', 'hero-portal-endpoint']),
    );
    expect(new Set(saved.flatMap((token) => Object.keys(token)))).toEqual(
      new Set(['id', 'hexobjectKey', 'groupType', 'twoSided', 'construction']),
    );
    expect(saved.find(({ id }) => id === turned)).toMatchObject({
      twoSided: { activeFace: 'BACK' },
    });
    expect(JSON.parse(await read())).toEqual(JSON.parse(raw));
    expect(tokensOnBoard((await boardOf(player)).map)).toEqual(tokensOnBoard(board.map));
  });

  it('REQ-DB-020 leaving deletes the stacks and the next delve is new and full', async () => {
    const player = await heroInDelve();
    const cell = await besideItems(player);
    await mineTop(player, cell);
    const board = await boardOf(player);
    const exit = tokensOnBoard(board.map).find(({ hexobjectKey }) => hexobjectKey === 'cave-exit')!;
    const beside = getHexNeighbors(TokenRegistry.required(board.map).placeOf(exit.id)!.at).find(
      (near) => canEnter(board.map.tileAt(near), HERO_ARRIVAL, boardCellsWithTokens(board.map)),
    )!;
    await storeHeroOn(kit().db, player, board, beside);

    expect(await act(player, { targetId: exit.id, action: ENTER })).toMatchObject({
      result: 'applied',
    });
    expect(await findStoredWorld(kit().db, player.expeditionId, player.boardId)).toBeNull();

    await placeHeroIn(world(), player.userId, player.heroId, 'cave');
    const { boardId } = (await world().snapshot(
      player.userId,
      player.heroId,
    )) as ClientWorldSnapshot;
    const next = await boardOf({ ...player, boardId });
    expect(boardId).not.toBe(player.boardId);
    expect(wallsOf(next).every(({ stack }) => stack.length === 5)).toBe(true);
    const old = new Set(tokensOnBoard(board.map).map(({ id }) => id));
    const boulders = wallsOf(next).flatMap(({ stack }) => stack.map(({ id }) => id));
    expect(boulders.filter((id) => old.has(id))).toEqual([]);
  });
});
