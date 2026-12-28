import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import type { ServerWorld } from '@hexoflat/engine';
import type { THexobject } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import type * as Catalogue from '@hexoflat/engine/content/boards/board-catalogue';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import type { THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { croupierOf } from '@hexoflat/engine/world/game-boards';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { boardCellsWithTokens, tokenOnBoard } from '@hexoflat/engine/world/token-commands';
import {
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import {
  onHeldMap,
  placeHeroIn,
  readStoredWorld,
  servedHeroCell,
  storeHeroOn,
} from './world-test-support';
import { WorldService } from './world.service';

vi.mock('@hexoflat/engine/content/boards/board-catalogue', async (importOriginal) => {
  const original = await importOriginal<typeof Catalogue>();
  const { staticRecipe } = await import('@hexoflat/engine/content/boards/recipes/static-recipe');
  const { StaticBoardDrawingSchema } = await import('@hexoflat/engine/content/boards/schemas');
  const { formatBoardRow, parseBoardRows } = await import('@hexoflat/engine/boards/board-rows');
  const { SILESIA_BOARD } = await import('@hexoflat/engine/content/boards/static/silesia');
  const { silesia } = original.BOARD_CATALOGUE;
  const grid = parseBoardRows(SILESIA_BOARD.rows);
  grid[4][7] = '9';
  grid[8][8] = 'A';
  const drawing = StaticBoardDrawingSchema.parse({
    ...SILESIA_BOARD,
    legend: { ...SILESIA_BOARD.legend, 9: { hexobjectKey: 'rock', instances: 5 } },
    rows: grid.map(formatBoardRow),
  });
  const redrawn = { ...silesia, drawing, recipe: staticRecipe(drawing) };
  return { ...original, BOARD_CATALOGUE: { ...original.BOARD_CATALOGUE, silesia: redrawn } };
});

const NEW_ROCKS = '7:4';
const NEW_TREE = '8:8';
const OLD_TREE = '5:5';
const OLD_ROCK = '10:2';
const BESIDE_GATE = '8:5';
const SILESIA_GATE = '9:5';
const CAMP_GATE = '7:4';
const CHANGES = 'srv-drawn-tokens';

type Player = { userId: string; heroId: string; expeditionId: string; boardId: string };
type Play = (board: ServerWorld) => void;
type SavedChanges = { boards: Record<string, { change: string; id: string }[]> };

describe.skipIf(!inject('dbAvailable'))(
  'REQ-TF-093 a new drawing meets saved progress (real Postgres)',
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

    const read = ({ expeditionId }: Player, key: string) =>
      readServerDocument(kit.db, expeditionId, key);
    const write = ({ expeditionId }: Player, key: string, document: unknown) =>
      kit.db.transaction((tx) =>
        writeServerDocument(tx, expeditionId, key, JSON.stringify(document)),
      );
    const held = ({ expeditionId, boardId }: Player) =>
      readStoredWorld(kit.db, expeditionId, boardId);

    async function played(player: Player, play: Play = () => undefined, at = BESIDE_GATE) {
      const board = await held(player);
      play(board);
      exploreCells(board.map, ...[NEW_ROCKS, NEW_TREE, OLD_TREE].map(parseCoordinateKey));
      await storeHeroOn(kit.db, player, board, parseCoordinateKey(at));
    }

    async function changesOf(player: Player) {
      const raw = await read(player, CHANGES);
      return raw ? ((JSON.parse(raw) as SavedChanges).boards[player.boardId] ?? []) : [];
    }

    const cut =
      (...ids: string[]): Play =>
      ({ map }) => {
        for (const id of ids) croupierOf(map).removeToken(map, id);
      };

    const put =
      (cell: string, kind: THexobjectKey, count = 1): Play =>
      ({ map }) => {
        for (let index = 0; index < count; index += 1)
          expect(
            croupierOf(map).placeNewToken(map, parseCoordinateKey(cell), (id) =>
              HexObjectFactory.create(id, kind),
            ).kind,
          ).toBe('PLACED');
      };

    const slots = ({ boardId }: Player, ...indexes: number[]) =>
      indexes.map((index) => `${boardId}:${NEW_ROCKS}${index ? `#${index}` : ''}`);

    async function savedBeforeRedraw(play: Play): Promise<Player> {
      const { userId, heroId } = await kit.newPlayer();
      await placeHeroIn(world, userId, heroId, 'silesia');
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      const { boardId } = (await world.snapshot(userId, heroId)) as ClientWorldSnapshot;
      const player = { userId, heroId, expeditionId, boardId };
      const added = [...slots(player, 0, 1, 2, 3, 4), `${boardId}:${NEW_TREE}`];
      await played(player, (board) => {
        cut(...added)(board);
        play(board);
      });
      const kept = (await changesOf(player)).filter(({ id }) => !added.includes(id));
      const boards = kept.length ? { [boardId]: kept } : {};
      await write(player, CHANGES, { format: 'drawn-tokens-v1', boards });
      const key = `srv-world:${boardId}`;
      const document = JSON.parse((await read(player, key))!) as object;
      await write(player, key, { ...document, drawingHash: 'drawn-before' });
      return player;
    }

    const served = async ({ userId, heroId }: Player) =>
      (await new WorldService(kit.db, kit.heroes).snapshot(userId, heroId)) as ClientWorldSnapshot;

    const idsAt = ({ tokens }: ClientWorldSnapshot, cell: string) =>
      tokens
        .filter(({ coordinates: at }) => `${at.columnIndex}:${at.rowIndex}` === cell)
        .map(({ id }) => id);

    async function enter(player: Player, boardId: string, gate: string) {
      const { userId, heroId } = player;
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

    it('REQ-TF-083 REQ-TF-086 two played rocks stay and three of five drawn ones fit', async () => {
      const player = await savedBeforeRedraw(put(NEW_ROCKS, 'rock', 2));

      const first = await served(player);

      const ids = idsAt(first, NEW_ROCKS);
      expect(ids.slice(0, 3)).toEqual(slots(player, 0, 1, 2));
      expect(ids.slice(3)).toEqual([
        expect.stringMatching(/^play:/),
        expect.stringMatching(/^play:/),
      ]);
      expect(idsAt(first, NEW_TREE)).toEqual([`${player.boardId}:${NEW_TREE}`]);
      expect((await served(player)).tokens).toEqual(first.tokens);

      await played(player);

      expect(await changesOf(player)).toEqual(
        slots(player, 3, 4).map((id) => ({ change: 'DEFERRED', id, hexobjectKey: 'rock' })),
      );
      expect(idsAt(await served(player), NEW_ROCKS)).toEqual(ids);
    });

    it('REQ-TF-088 a freed cell stays free over many saves of the same drawing', async () => {
      const player = await savedBeforeRedraw(put(NEW_TREE, 'rock'));
      const [stone] = idsAt(await served(player), NEW_TREE);
      expect(stone).toMatch(/^play:/);
      await played(player, cut(stone));
      const document = await read(player, CHANGES);

      for (let cycle = 0; cycle < 3; cycle += 1) await played(player);

      expect(idsAt(await served(player), NEW_TREE)).toEqual([]);
      expect(await read(player, CHANGES)).toBe(document);
      expect(await changesOf(player)).toEqual([
        { change: 'DEFERRED', id: `${player.boardId}:${NEW_TREE}`, hexobjectKey: 'tree' },
      ]);
    });

    it('REQ-TF-084 REQ-TF-093 progress survives the redraw, a trip and a return', async () => {
      const player = await savedBeforeRedraw((board) => {
        const { map } = board;
        const rock = tokenOnBoard(map, `${map.id}:${OLD_ROCK}`) as THexobject & {
          resource: object;
        };
        cut(`${map.id}:${OLD_TREE}`)(board);
        croupierOf(map).changeTokenState(map, rock.id, {
          ...rock,
          resource: { ...rock.resource, amount: 1 },
        } as THexobject);
        put(NEW_TREE, 'rock')(board);
      });
      const { boardId } = player;
      const before = await served(player);

      const left = await enter(player, boardId, SILESIA_GATE);
      expect(left).toMatchObject({ result: 'applied', travel: { locationKey: 'camping' } });
      const back = await enter(player, left.hero!.mapId, CAMP_GATE);

      expect(back).toMatchObject({ result: 'applied', hero: { mapId: boardId } });
      const after = await served(player);
      expect(idsAt(after, OLD_TREE)).toEqual([]);
      expect(idsAt(after, NEW_TREE)).toEqual(idsAt(before, NEW_TREE));
      expect(idsAt(after, NEW_TREE)).toEqual([expect.stringMatching(/^play:/)]);
      expect(tokenOnBoard((await held(player)).map, `${boardId}:${OLD_ROCK}`)).toMatchObject({
        resource: { amount: 1 },
      });
      expect((await changesOf(player)).map(({ change }) => change).sort()).toEqual([
        'CHANGED',
        'DEFERRED',
        'REMOVED',
      ]);
    });

    it('REQ-TF-090 a hero on the cell of an admitted tree moves to a free cell', async () => {
      const player = await savedBeforeRedraw(() => undefined);
      const stacks = JSON.parse((await read(player, 'srv-placement'))!) as {
        boards: Record<string, Record<string, unknown>>;
      };
      const { [BESIDE_GATE]: hero, ...others } = stacks.boards[player.boardId];
      stacks.boards[player.boardId] = { ...others, [NEW_TREE]: hero };
      await write(player, 'srv-placement', stacks);

      const snapshot = await served(player);

      expect(idsAt(snapshot, NEW_TREE)).toEqual([`${player.boardId}:${NEW_TREE}`]);
      expect(servedHeroCell(snapshot)).not.toEqual(parseCoordinateKey(NEW_TREE));
    });

    it('REQ-TF-095 a tree above a hidden drawn rock is served and the rock is not', async () => {
      const player = await savedBeforeRedraw((board) => {
        const { map } = board;
        const id = `${map.id}:${OLD_ROCK}`;
        const rock = tokenOnBoard(map, id)!;
        croupierOf(map).changeTokenState(map, id, { ...rock, concealed: true });
        put(OLD_ROCK, 'tree')(board);
        exploreCells(map, parseCoordinateKey(OLD_ROCK));
      });
      await played(player);

      const snapshot = await served(player);

      expect(idsAt(snapshot, OLD_ROCK)).toEqual([expect.stringMatching(/^play:/)]);
      expect(JSON.stringify(snapshot)).not.toContain(`${player.boardId}:${OLD_ROCK}`);
      const { map } = await held(player);
      const stack = boardCellsWithTokens(map).stackAt(map.tileAt(parseCoordinateKey(OLD_ROCK))!);
      expect(stack.map(({ hexobjectKey }) => hexobjectKey)).toEqual(['rock', 'tree']);
    });

    it('REQ-TF-091 two played tokens that cannot share a cell stay a damaged save', async () => {
      const player = await savedBeforeRedraw(put(NEW_TREE, 'rock'));
      const stacks = JSON.parse((await read(player, 'srv-placement'))!) as {
        boards: Record<string, Record<string, { id: string; hexobjectKey: string }[]>>;
      };
      const board = stacks.boards[player.boardId];
      board[NEW_TREE].push({ ...board[NEW_TREE][0], id: 'play:t999', hexobjectKey: 'tree' });
      await write(player, 'srv-placement', stacks);
      const raw = await read(player, 'srv-placement');

      await expect(world.snapshot(player.userId, player.heroId)).rejects.toMatchObject({
        code: 'SAVE_DOCUMENT_INVALID',
      });
      expect(await read(player, 'srv-placement')).toBe(raw);
    });
  },
);
