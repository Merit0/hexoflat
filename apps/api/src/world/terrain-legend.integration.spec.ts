import { describe, expect, inject, it } from 'vitest';
import type { ServerWorld } from '@hexoflat/engine';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { outcomeOf } from '@hexoflat/engine/world/back-outcome';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { tokenOnBoard } from '@hexoflat/engine/world/token-commands';
import { harvestPlay, type Player } from './harvest-play-kit';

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

    async function besideItems(cell: string, beside: string): Promise<Player> {
      for (let turn = 0; turn < PLAYER_LIMIT; turn += 1) {
        let found = false;
        const player = await play.heroBeside(beside, (board) => {
          exploreCells(board.map, parseCoordinateKey(cell));
          found = holdsItemsOnly(board, cell);
        });
        if (found) return player;
      }
      throw new Error(`no player has five items on ${cell}`);
    }

    it.each([
      ['16:4', '15:4', '7:0', 'stone'],
      ['7:0', '7:1', '16:4', 'mountain'],
    ])(
      'REQ-RT-092 the stack on %s is harvested to the end and stays away',
      async (cell, beside, other, terrain) => {
        const player = await besideItems(cell, beside);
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
