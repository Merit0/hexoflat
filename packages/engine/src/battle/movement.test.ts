import { describe, expect, it } from 'vitest';
import {
  battleWith,
  giveTurn,
  hero,
  heroDoes,
  hexagonBoard,
  rejectionOf,
  skeleton,
} from './battle-test-setup';
import { participantsOf, positionOf } from './participants';

function heroFirst(board = hexagonBoard(), heroAt = { columnIndex: 9, rowIndex: 8 }) {
  return giveTurn(
    battleWith([hero(heroAt), skeleton('s1', { columnIndex: 12, rowIndex: 8 })], board),
    ['hero', 's1'],
  );
}

describe('REQ-BTL-003 step prices', () => {
  it('charges 1 on floor, 2 on rubble, 2 to climb a ledge and 1 to come down', () => {
    let battle = heroFirst(hexagonBoard(3, { '8:8': 'rubble', '8:7': 'ledge' }));
    battle = heroDoes(battle, { kind: 'move', hex: { columnIndex: 10, rowIndex: 8 } }).battle;
    expect(battle.turnWill).toBe(19);
    battle = heroDoes(battle, { kind: 'move', hex: { columnIndex: 9, rowIndex: 8 } }).battle;
    battle = heroDoes(battle, { kind: 'move', hex: { columnIndex: 8, rowIndex: 8 } }).battle;
    expect(battle.turnWill).toBe(16);

    let ledge = heroFirst(hexagonBoard(3, { '8:7': 'ledge' }));
    ledge = heroDoes(ledge, { kind: 'move', hex: { columnIndex: 8, rowIndex: 7 } }).battle;
    expect(ledge.turnWill).toBe(18);
    ledge = heroDoes(ledge, { kind: 'move', hex: { columnIndex: 9, rowIndex: 8 } }).battle;
    expect(ledge.turnWill).toBe(17);
  });

  it('refuses walls, creatures, holes and hexes further than one step', () => {
    const battle = heroFirst(hexagonBoard(3, { '10:8': 'wall' }));
    expect(
      rejectionOf(heroDoes(battle, { kind: 'move', hex: { columnIndex: 10, rowIndex: 8 } }).events),
    ).toBe('HEX_BLOCKED');
    expect(
      rejectionOf(heroDoes(battle, { kind: 'move', hex: { columnIndex: 11, rowIndex: 8 } }).events),
    ).toBe('NOT_ADJACENT');

    const edge = heroFirst(hexagonBoard(), { columnIndex: 11, rowIndex: 7 });
    expect(
      rejectionOf(heroDoes(edge, { kind: 'move', hex: { columnIndex: 12, rowIndex: 7 } }).events),
    ).toBe('HEX_BLOCKED');
    expect(
      rejectionOf(heroDoes(edge, { kind: 'move', hex: { columnIndex: 12, rowIndex: 8 } }).events),
    ).toBe('HEX_BLOCKED');
  });

  it('refuses a step it cannot pay for and leaves the state untouched', () => {
    const battle = heroFirst();
    battle.turnWill = 0;
    const result = heroDoes(battle, { kind: 'move', hex: { columnIndex: 10, rowIndex: 8 } });
    expect(rejectionOf(result.events)).toBe('INSUFFICIENT_WILL');
    expect(result.events[0].payload).toMatchObject({ cost: 1, left: 0 });
    expect(result.battle).toBe(battle);
  });
});

describe('REQ-BTL-012 undo', () => {
  it('takes steps back one by one and returns their Will', () => {
    let battle = heroFirst(hexagonBoard(3, { '8:8': 'rubble' }));
    battle = heroDoes(battle, { kind: 'move', hex: { columnIndex: 8, rowIndex: 8 } }).battle;
    battle = heroDoes(battle, { kind: 'move', hex: { columnIndex: 7, rowIndex: 8 } }).battle;
    expect(battle.turnWill).toBe(17);

    battle = heroDoes(battle, { kind: 'undo-step' }).battle;
    expect(positionOf(battle, participantsOf(battle)[0])).toEqual({ columnIndex: 8, rowIndex: 8 });
    battle = heroDoes(battle, { kind: 'undo-step' }).battle;
    expect(positionOf(battle, participantsOf(battle)[0])).toEqual({ columnIndex: 9, rowIndex: 8 });
    expect(battle.turnWill).toBe(20);
    expect(rejectionOf(heroDoes(battle, { kind: 'undo-step' }).events)).toBe('NOTHING_TO_UNDO');
  });

  it('forgets the steps once the hero strikes', () => {
    let battle = giveTurn(
      battleWith([
        hero({ columnIndex: 9, rowIndex: 8 }),
        skeleton('s1', { columnIndex: 11, rowIndex: 8 }),
      ]),
      ['hero', 's1'],
    );
    battle = heroDoes(battle, { kind: 'move', hex: { columnIndex: 10, rowIndex: 8 } }).battle;
    battle = heroDoes(battle, { kind: 'strike', targetId: 's1', hand: 'right' }).battle;
    expect(battle.undo).toEqual([]);
    expect(rejectionOf(heroDoes(battle, { kind: 'undo-step' }).events)).toBe('NOTHING_TO_UNDO');
  });
});
