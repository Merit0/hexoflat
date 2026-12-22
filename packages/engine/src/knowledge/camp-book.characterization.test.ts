import { exploreBoard } from '../world/exploration-test-setup';
import { describe, expect, it } from 'vitest';
import { drawnBoard } from '../board-setup/drawn-board-test-setup';
import { CAMPING_BOARD } from '../content/boards/static/camping';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { CAMP_BOOK_HEX, canReachBook } from './camp-book';
import { inTestGame } from '../world/game-boards-test-setup';

function camp(revealed: boolean) {
  const { map } = inTestGame(drawnBoard(CAMPING_BOARD));
  if (revealed) exploreBoard(map);
  return map;
}

const besideBook = getHexNeighbors(CAMP_BOOK_HEX)[0];
const farFromBook = camp(true).cells.find(
  ({ coordinates }) =>
    coordinateKey(coordinates) !== coordinateKey(CAMP_BOOK_HEX) &&
    !getHexNeighbors(coordinates).some(
      (hex) => coordinateKey(hex) === coordinateKey(CAMP_BOOK_HEX),
    ),
)!.coordinates;

describe('T4c-6a characterization: canReachBook reads the Book token beside the hero', () => {
  it.skip('a hero beside the revealed Book reaches it @needs-tokens:drawn', () => {
    expect(canReachBook(camp(true), besideBook)).toBe(true);
  });

  it('a hero away from the Book, on it or without a position does not reach it', () => {
    const map = camp(true);
    expect(canReachBook(map, farFromBook)).toBe(false);
    expect(canReachBook(map, CAMP_BOOK_HEX)).toBe(false);
    expect(canReachBook(map, null)).toBe(false);
  });

  it('a Book under fog is not reached', () => {
    expect(canReachBook(camp(false), besideBook)).toBe(false);
  });
});
