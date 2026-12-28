import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import type { ServerWorld } from '@hexoflat/engine';
import type { THexobject } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import type * as Catalogue from '@hexoflat/engine/content/boards/board-catalogue';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { croupierOf } from '@hexoflat/engine/world/game-boards';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import {
  accessibleTokenOf,
  boardCellsWithTokens,
  tokenOnBoard,
} from '@hexoflat/engine/world/token-commands';
import { ensureExpedition, readServerDocument } from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import { onHeldMap, placeHeroIn, readStoredWorld, storeHeroOn } from './world-test-support';
import { WorldService } from './world.service';

vi.mock('@hexoflat/engine/content/boards/board-catalogue', async (importOriginal) => {
  const original = await importOriginal<typeof Catalogue>();
  const { staticRecipe } = await import('@hexoflat/engine/content/boards/recipes/static-recipe');
  const { StaticBoardDrawingSchema } = await import('@hexoflat/engine/content/boards/schemas');
  const { formatBoardRow, parseBoardRows } = await import('@hexoflat/engine/boards/board-rows');
  const { SILESIA_BOARD } = await import('@hexoflat/engine/content/boards/static/silesia');
  const { silesia } = original.BOARD_CATALOGUE;
  const grid = parseBoardRows(SILESIA_BOARD.rows);
  grid[5][5] = '9';
  const drawing = StaticBoardDrawingSchema.parse({
    ...SILESIA_BOARD,
    legend: { ...SILESIA_BOARD.legend, 9: { hexobjectKey: 'rock', instances: 5 } },
    rows: grid.map(formatBoardRow),
  });
  const stacked = { ...silesia, drawing, recipe: staticRecipe(drawing) };
  return { ...original, BOARD_CATALOGUE: { ...original.BOARD_CATALOGUE, silesia: stacked } };
});

const STACK = '5:5';
const BESIDE = '4:5';

type Player = { userId: string; heroId: string; expeditionId: string; boardId: string };

describe.skipIf(!inject('dbAvailable'))(
  'REQ-TF-077 a visible stack of rocks (real Postgres)',
  () => {
    let kit: TestKit;
    let world: WorldService;

    beforeAll(() => {
      kit = createTestKit();
      world = new WorldService(kit.db, kit.heroes);
    });
    afterAll(async () => {
      await kit.close();
    });

    async function heroBesideStack(): Promise<Player> {
      const { userId, heroId } = await kit.newPlayer();
      await placeHeroIn(world, userId, heroId, 'silesia');
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      const { boardId } = (await world.snapshot(userId, heroId)) as ClientWorldSnapshot;
      const player = { userId, heroId, expeditionId, boardId };
      await played(player, () => undefined);
      return player;
    }

    const held = ({ expeditionId, boardId }: Player) =>
      readStoredWorld(kit.db, expeditionId, boardId);

    async function played(player: Player, play: (board: ServerWorld) => void) {
      const board = await held(player);
      play(board);
      exploreCells(board.map, parseCoordinateKey(STACK));
      await storeHeroOn(kit.db, player, board, parseCoordinateKey(BESIDE));
    }

    const stackOn = ({ map }: ServerWorld): readonly THexobject[] =>
      boardCellsWithTokens(map).stackAt(map.tileAt(parseCoordinateKey(STACK))!);

    async function servedStack({ userId, heroId }: Player) {
      const fresh = new WorldService(kit.db, kit.heroes);
      const { tokens } = (await fresh.snapshot(userId, heroId)) as ClientWorldSnapshot;
      return tokens.filter(({ coordinates: at }) => `${at.columnIndex}:${at.rowIndex}` === STACK);
    }

    async function interact({ userId, heroId }: Player, targetId: string) {
      const { revision, state } = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
      const type = 'WORLD_INTERACT';
      const payload = { toolId: `${heroId}:hand:weapon`, targetId, action: 'ENTER' };
      return world.execute(userId, {
        commandId: randomUUID(),
        heroId,
        aggregate: 'progress',
        expectedRevision: revision,
        command: { type, payload: { heroId, ...onHeldMap(type, payload, state) } },
      });
    }

    const slot = ({ boardId }: Player, index: number) =>
      `${boardId}:${STACK}${index ? `#${index}` : ''}`;
    const slots = (player: Player, ...indexes: number[]) =>
      indexes.map((index) => slot(player, index));

    function take(player: Player, { map }: ServerWorld, index: number): void {
      croupierOf(map).removeToken(map, slot(player, index));
    }

    function mine(player: Player, { map }: ServerWorld, index: number): void {
      const rock = tokenOnBoard(map, slot(player, index)) as THexobject & { resource: object };
      const next = { ...rock, resource: { ...rock.resource, amount: 7 } } as THexobject;
      croupierOf(map).changeTokenState(map, rock.id, next);
    }

    it('REQ-TF-077 REQ-TF-079 the server sends five open rocks of one hex', async () => {
      const player = await heroBesideStack();

      const sent = await servedStack(player);

      expect(sent.map(({ id }) => id)).toEqual(slots(player, 0, 1, 2, 3, 4));
      expect(sent.every(({ kind }) => kind === 'rock')).toBe(true);
    });

    it('REQ-TF-077 a partly used stack comes back with its ids, state, order and top', async () => {
      const player = await heroBesideStack();
      await played(player, (board) => {
        take(player, board, 4);
        take(player, board, 1);
        mine(player, board, 2);
      });
      const document = await readServerDocument(kit.db, player.expeditionId, 'srv-drawn-tokens');

      for (let cycle = 0; cycle < 2; cycle += 1) await played(player, () => undefined);

      const board = await held(player);
      const stack = stackOn(board);
      expect(stack.map(({ id }) => id)).toEqual(slots(player, 0, 2, 3));
      expect(stack[1]).toMatchObject({ resource: { amount: 7 } });
      expect(stack[0]).not.toMatchObject({ resource: { amount: 7 } });
      expect(accessibleTokenOf(board.map, slot(player, 0))?.id).toBe(slot(player, 3));
      expect((await servedStack(player)).map(({ id }) => id)).toEqual(slots(player, 0, 2, 3));
      expect(await readServerDocument(kit.db, player.expeditionId, 'srv-drawn-tokens')).toBe(
        document,
      );
    });

    it('REQ-TF-078 a played rock stays on top of the drawn ones', async () => {
      const player = await heroBesideStack();
      await played(player, (board) => {
        take(player, board, 4);
        const { map } = board;
        const placed = croupierOf(map).placeNewToken(map, parseCoordinateKey(STACK), (id) =>
          HexObjectFactory.create(id, 'rock'),
        );
        expect(placed.kind).toBe('PLACED');
      });

      const ids = (await servedStack(player)).map(({ id }) => id);

      expect(ids.slice(0, 4)).toEqual(slots(player, 0, 1, 2, 3));
      expect(ids).toHaveLength(5);
      expect(ids[4]).toMatch(/^play:t\d+$/);
    });

    it('REQ-TF-074 a command for a covered, a removed and the top rock changes nothing', async () => {
      const player = await heroBesideStack();
      await played(player, (board) => take(player, board, 4));
      const before = await servedStack(player);

      const covered = await interact(player, slot(player, 0));
      const stale = await interact(player, slot(player, 4));
      const top = await interact(player, slot(player, 3));

      expect(covered).toMatchObject({ result: 'rejected', code: 'TOKEN_COVERED' });
      expect(stale).toMatchObject({ result: 'rejected', code: 'HIDDEN' });
      expect(top).toMatchObject({ result: 'rejected', code: 'INVALID_ACTION' });
      expect(await servedStack(player)).toEqual(before);
    });
  },
);
