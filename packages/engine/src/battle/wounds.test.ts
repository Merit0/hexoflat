import { describe, expect, it } from 'vitest';
import {
  battleWith,
  enemyDoes,
  enemyTurn,
  eventTypes,
  giveTurn,
  hero,
  heroDoes,
  rejectionOf,
  skeleton,
} from './battle-test-setup';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { hpOf, participantsOf } from './participants';

describe('REQ-BTL-017 shields only exist inside the block window', () => {
  const start = () =>
    giveTurn(
      battleWith([
        hero({ columnIndex: 9, rowIndex: 8 }),
        skeleton('s1', { columnIndex: 12, rowIndex: 8 }),
      ]),
      ['hero', 's1'],
    );

  it('refuses a shield on the hero turn', () => {
    const { events } = heroDoes(start(), {
      kind: 'place-shield',
      hex: { columnIndex: 10, rowIndex: 8 },
    });
    expect(rejectionOf(events)).toBe('WRONG_PHASE');
  });

  it('never locks movement', () => {
    const { events } = heroDoes(start(), { kind: 'move', hex: { columnIndex: 9, rowIndex: 9 } });
    expect(eventTypes(events)).toEqual(['CREATURE_MOVED']);
  });
});

describe('REQ-BTL-021 wounds (where the hits landed)', () => {
  function struck(hexes: IHexCoordinates[]) {
    let battle = giveTurn(
      battleWith([
        hero({ columnIndex: 9, rowIndex: 8 }, { hp: 12, maxHp: 12 }),
        ...hexes.map((pos, i) => skeleton(`s${i + 1}`, pos)),
      ]),
      [...hexes.map((_, i) => `s${i + 1}`), 'hero'],
    );
    for (let i = 0; i < hexes.length; i++) {
      battle = enemyTurn(battle).battle;
      battle = heroDoes(battle, { kind: 'take-hit' }).battle;
      battle = enemyTurn(battle).battle;
    }
    return battle;
  }

  it('remembers the hex each landed hit came from', () => {
    const taken = struck([
      { columnIndex: 10, rowIndex: 8 },
      { columnIndex: 8, rowIndex: 8 },
    ]);
    expect(taken.wounds.hero).toEqual(
      expect.arrayContaining([
        { columnIndex: 10, rowIndex: 8 },
        { columnIndex: 8, rowIndex: 8 },
      ]),
    );
    expect(taken.wounds.hero).toHaveLength(2);
  });

  it('leaves no wound when the shield took the blow', () => {
    let battle = giveTurn(
      battleWith([
        hero({ columnIndex: 9, rowIndex: 8 }),
        skeleton('s1', { columnIndex: 10, rowIndex: 8 }),
      ]),
      ['s1', 'hero'],
    );
    battle = enemyTurn(battle).battle;
    battle = heroDoes(battle, {
      kind: 'place-shield',
      hex: { columnIndex: 10, rowIndex: 8 },
    }).battle;
    battle = heroDoes(battle, {
      kind: 'place-shield',
      hex: { columnIndex: 9, rowIndex: 9 },
    }).battle;
    const aiming = heroDoes(battle, { kind: 'reaction-timeout' }).battle;
    const blocked = enemyDoes(aiming, {
      kind: 'aim',
      hex: { columnIndex: 10, rowIndex: 8 },
    }).battle;
    expect(blocked.wounds.hero ?? []).toEqual([]);
  });

  it('forgets the wounds when a new round starts', () => {
    const taken = struck([{ columnIndex: 10, rowIndex: 8 }]);
    expect(taken.wounds.hero).toHaveLength(1);
    const later = heroDoes(taken, { kind: 'end-turn' }).battle;
    expect(later.round).toBe(2);
    expect(later.wounds).toEqual({});
  });

  it('leaves no drop on the hero hex when the hero himself hits an enemy', () => {
    const battle = giveTurn(
      battleWith([
        hero({ columnIndex: 9, rowIndex: 8 }),
        skeleton('s1', { columnIndex: 10, rowIndex: 8 }),
      ]),
      ['hero', 's1'],
    );
    const after = heroDoes(battle, { kind: 'strike', targetId: 's1', hand: 'right' }).battle;
    expect(hpOf(participantsOf(after)[1])).toBeLessThan(3);
    expect(after.wounds).toEqual({});
  });
});
