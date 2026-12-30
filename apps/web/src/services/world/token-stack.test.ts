import { describe, expect, it } from 'vitest';
import type { BoardSnapshot } from '@/services/world/board-snapshot';
import { heroTokenAt, tokenPileAt } from '@/test-support/board-fixtures';
import { coveredTokenIds, stackOf } from './token-stack';

type View = BoardSnapshot['tokens'][number];
const CELL = { columnIndex: 5, rowIndex: 4 };
const NEIGHBOUR = { columnIndex: 6, rowIndex: 4 };
const idsOf = (tokens: readonly View[]) => tokens.map(({ id }) => id);

describe('the stacks of a snapshot', () => {
  it.each([1, 2, 3, 4, 5])('REQ-RT-098 a stack of %i boulders has %i members', (count) => {
    const boulders = tokenPileAt('boulder', count, CELL);

    expect(stackOf([heroTokenAt(CELL), ...boulders], boulders[count - 1])).toEqual(boulders);
  });

  it('REQ-RT-099 the back of the top token changes no membership', () => {
    const boulders = tokenPileAt('boulder', 5, CELL);
    for (const activeKind of ['diamond', 'cave-entrance', null]) {
      const top: View = { ...boulders[4], face: 'BACK', activeKind };
      const mined = [...boulders.slice(0, 4), top];

      expect(stackOf(mined, top)).toEqual(mined);
      expect([...coveredTokenIds(mined)]).toEqual(idsOf(boulders.slice(0, 3)));
    }
  });

  it('REQ-RT-100 another kind, another cell and a kind without a stack are not members', () => {
    const boulders = tokenPileAt('boulder', 2, CELL);
    const trees = tokenPileAt('tree', 3, CELL);
    const stone = tokenPileAt('stone', 1, CELL);
    const tokens = [...trees, ...boulders, ...stone, ...tokenPileAt('boulder', 1, NEIGHBOUR)];

    expect(stackOf(tokens, boulders[0])).toEqual(boulders);
    expect(stackOf(tokens, trees[0])).toEqual([]);
    expect([...coveredTokenIds(tokens)]).toEqual([boulders[0].id]);
  });
});
