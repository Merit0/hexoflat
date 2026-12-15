import { describe, expect, it } from 'vitest';
import { createSeededRandom } from '../utils/random-seeded';
import { drawInitiative, orderByDraws } from './initiative';
import { battleWith, enemyTurn, giveTurn, hero, heroDoes, skeleton } from './battle-test-setup';

describe('REQ-BTL-001 initiative', () => {
  it('deals tokens 1..N without repeats', () => {
    const draws = drawInitiative(
      ['a', 'b', 'c', 'd'],
      createSeededRandom({ seed: 's', counter: 0 }),
    );
    expect(Object.values(draws).sort()).toEqual([1, 2, 3, 4]);
  });

  it('orders creatures from token 1 up, so the lowest token acts first', () => {
    expect(orderByDraws({ a: 2, b: 4, c: 1, d: 3 })).toEqual(['c', 'a', 'd', 'b']);
  });

  it('rolls at battle start and the first in order takes the turn', () => {
    const battle = battleWith([
      hero({ columnIndex: 7, rowIndex: 8 }),
      skeleton('s1', { columnIndex: 11, rowIndex: 8 }),
    ]);
    expect(battle.round).toBe(1);
    expect(Object.values(battle.draws).sort()).toEqual([1, 2]);
    expect(battle.activeId).toBe(battle.order[0]);
  });

  it('rolls once and keeps the same order for the whole fight, skipping the fallen', () => {
    const start = battleWith([
      hero({ columnIndex: 6, rowIndex: 8 }),
      skeleton('s1', { columnIndex: 12, rowIndex: 8 }, { hp: 0 }),
      skeleton('s2', { columnIndex: 11, rowIndex: 7 }),
    ]);
    let battle = giveTurn(start, ['hero', 's1', 's2']);
    const drawsBefore = structuredClone(battle.draws);
    battle = heroDoes(battle, { kind: 'end-turn' }).battle;
    expect(battle.activeId).toBe('s2');

    battle = enemyTurn(battle).battle;
    battle = heroDoes(battle, { kind: 'take-hit' }).battle;
    battle = enemyTurn(battle).battle;
    expect(battle.round).toBe(2);
    expect(battle.activeId).toBe('hero');
    expect(battle.order).toEqual(['hero', 's1', 's2']);
    expect(battle.draws).toEqual(drawsBefore);
  });
});
