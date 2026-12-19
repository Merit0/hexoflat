import { describe, expect, it } from 'vitest';
import { pathOf } from './board-snapshot';

const hero = { columnIndex: 4, rowIndex: 2 };
const first = { columnIndex: 5, rowIndex: 2 };
const second = { columnIndex: 6, rowIndex: 2 };
const reach = [
  { at: first, via: hero, steps: 1, cost: 1 },
  { at: second, via: first, steps: 2, cost: 1 },
];

describe('server reach path', () => {
  it('REQ-MOVE-46 follows via from an adjacent target to the hero', () => {
    expect(pathOf(reach, first)).toEqual([first, hero]);
  });

  it('REQ-MOVE-46 follows via from a distant target through its parent to the hero', () => {
    expect(pathOf(reach, second)).toEqual([second, first, hero]);
  });
});
