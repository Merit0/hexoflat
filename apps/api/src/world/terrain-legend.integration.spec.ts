import { describe, expect, inject, it, vi } from 'vitest';
import type { ServerWorld } from '@hexoflat/engine';
import type * as Catalogue from '@hexoflat/engine/content/boards/board-catalogue';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { outcomeOf } from '@hexoflat/engine/world/back-outcome';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { tokenOnBoard } from '@hexoflat/engine/world/token-commands';
import { BESIDE, harvestPlay, type Player } from './harvest-play-kit';

vi.mock('@hexoflat/engine/content/boards/board-catalogue', async (importOriginal) => {
  const original = await importOriginal<typeof Catalogue>();
  const { staticRecipe } = await import('@hexoflat/engine/content/boards/recipes/static-recipe');
  const { StaticBoardDrawingSchema } = await import('@hexoflat/engine/content/boards/schemas');
  const { formatBoardRow, parseBoardRows } = await import('@hexoflat/engine/boards/board-rows');
  const { SILESIA_BOARD } = await import('@hexoflat/engine/content/boards/static/silesia');
  const { silesia } = original.BOARD_CATALOGUE;
  const grid = parseBoardRows(SILESIA_BOARD.rows);
  grid[4][7] = '&';
  grid[4][9] = '^';
  const boulders = { hexobjectKey: 'boulder', instances: 5 };
  const drawing = StaticBoardDrawingSchema.parse({
    ...SILESIA_BOARD,
    legend: { ...SILESIA_BOARD.legend, '&': boulders, '^': boulders },
    rows: grid.map(formatBoardRow),
  });
  const drawn = { ...silesia, drawing, recipe: staticRecipe(drawing) };
  return { ...original, BOARD_CATALOGUE: { ...original.BOARD_CATALOGUE, silesia: drawn } };
});

const PLAYER_LIMIT = 30;
const STACK_SIZE = 5;

describe.skipIf(!inject('dbAvailable'))(
  'REQ-RT-092 boulders on drawn terrain (real Postgres)',
  () => {
    const play = harvestPlay();

    const slots = (boardId: string, cell: string) =>
      Array.from({ length: STACK_SIZE }, (_, index) =>
        index ? `${boardId}:${cell}#${index}` : `${boardId}:${cell}`,
      );

    const holdsItemsOnly = ({ map, worldSeed }: ServerWorld, cell: string) =>
      slots(map.id, cell).every((id) => {
        const outcome = outcomeOf(tokenOnBoard(map, id)!, worldSeed);
        return outcome?.type === 'TOKEN' && outcome.hexobjectKey !== 'cave-entrance';
      });

    async function besideItems(cell: string): Promise<Player> {
      for (let turn = 0; turn < PLAYER_LIMIT; turn += 1) {
        let found = false;
        const player = await play.heroBeside(BESIDE, (board) => {
          exploreCells(board.map, parseCoordinateKey(cell));
          found = holdsItemsOnly(board, cell);
        });
        if (found) return player;
      }
      throw new Error(`no player has five items on ${cell}`);
    }

    it.each([
      ['7:4', '9:4', 'stone'],
      ['9:4', '7:4', 'mountain'],
    ])(
      'REQ-RT-092 the stack on %s is harvested to the end and stays away',
      async (cell, other, terrain) => {
        const player = await besideItems(cell);
        const ids = slots(player.boardId, cell);
        const shown = async (at: string) =>
          play.at(await play.served(player), at).map(({ id }) => id);
        expect(await shown(cell)).toEqual(ids);

        for (let left = STACK_SIZE; left > 0; left -= 1) {
          const top = ids[left - 1];
          const { pickaxe } = await play.giveTools(player.heroId);
          expect(await play.mine({ ...player, pickaxe }, top)).toMatchObject({ result: 'applied' });
          expect(await shown(cell)).toEqual(ids.slice(0, left));
          expect(tokenOnBoard((await play.boardOf(player)).map, top)?.twoSided).toMatchObject({
            activeFace: 'BACK',
          });
          await play.emptyHands(player);
          expect(await play.act(player, { targetId: top, action: 'TAKE' })).toMatchObject({
            result: 'applied',
          });
          expect(await shown(cell)).toEqual(ids.slice(0, left - 1));
        }

        await play.tripToCamp(player);
        const { map } = await play.boardOf(player);
        expect(await shown(cell)).toEqual([]);
        expect(map.tileAt(parseCoordinateKey(cell))?.cellType).toBe(terrain);
        expect(slots(player.boardId, other).every((id) => tokenOnBoard(map, id))).toBe(true);
      },
    );
  },
);
