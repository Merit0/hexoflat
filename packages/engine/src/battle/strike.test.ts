import { describe, expect, it } from 'vitest';
import {
  battleWith,
  giveTurn,
  hero,
  heroDoes,
  hexagonBoard,
  rejectionOf,
  skeleton,
  strikeOpened,
} from './battle-test-setup';
import type { BattleState } from './battle-state';
import { strikeSideHexes } from './battle-board';
import { hpOf, participantsOf, positionOf, setHp } from './participants';

function heroNextToSkeleton(
  board = hexagonBoard(),
  heroOverrides = {},
  skeletonOverrides = {},
): BattleState {
  return giveTurn(
    battleWith(
      [
        hero({ columnIndex: 9, rowIndex: 8 }, heroOverrides),
        skeleton('s1', { columnIndex: 10, rowIndex: 8 }, skeletonOverrides),
      ],
      board,
    ),
    ['hero', 's1'],
  );
}

describe('REQ-BTL-004 melee strike', () => {
  it('costs 7 Will, lands at once on an undefended target and keeps the weapon power', () => {
    const { battle, events } = heroDoes(heroNextToSkeleton(), {
      kind: 'strike',
      targetId: 's1',
      hand: 'right',
    });
    expect(battle.turnWill).toBe(13);
    expect(hpOf(participantsOf(battle)[1])).toBe(1);
    expect(battle.pending).toEqual([]);
    expect(events[0].type).toBe('STRIKE_DEALT');
    expect(events.map((e) => e.type)).toContain('STRIKE_LANDED');
  });

  it('opens the block window and waits for the defender when the target holds a shield', () => {
    const shielded = giveTurn(
      battleWith([
        hero({ columnIndex: 9, rowIndex: 8 }),
        skeleton(
          's1',
          { columnIndex: 10, rowIndex: 8 },
          { hands: { right: null, left: { key: 'bone-buckler', shieldCapacity: 1 } } },
        ),
      ]),
      ['s1', 'hero'],
    );
    const opened = strikeOpened(shielded, 'hero', 's1');
    expect(opened.reaction).toMatchObject({ stage: 'block', attackerId: 'hero' });
    expect(opened.pending).toHaveLength(1);
    expect(opened.pending[0]).toMatchObject({ attackerId: 'hero', targetId: 's1', power: 2 });
  });

  it('picks a target that can be reached, and walks to it only after the block window', () => {
    const battle = giveTurn(
      battleWith([
        hero({ columnIndex: 9, rowIndex: 8 }),
        skeleton('s1', { columnIndex: 11, rowIndex: 8 }),
      ]),
      ['hero', 's1'],
    );
    const { battle: after, events } = heroDoes(battle, {
      kind: 'strike',
      targetId: 's1',
      hand: 'right',
    });
    expect(events.map((e) => e.type)).toContain('CREATURE_MOVED');
    expect(positionOf(after, participantsOf(after)[0])).toEqual({ columnIndex: 10, rowIndex: 8 });
    expect(hpOf(participantsOf(after)[1])).toBe(1);
  });

  it('refuses a target no neighbouring hex of which can be reached with the Will left', () => {
    const battle = giveTurn(
      battleWith([
        hero({ columnIndex: 9, rowIndex: 8 }),
        skeleton('s1', { columnIndex: 12, rowIndex: 8 }),
      ]),
      ['hero', 's1'],
    );
    battle.turnWill = 8;
    const { events } = heroDoes(battle, { kind: 'strike', targetId: 's1', hand: 'right' });
    expect(rejectionOf(events)).toBe('NOT_ADJACENT');
  });

  it('lets each weapon strike once per turn and refuses an empty or shield hand', () => {
    const twoBlades = {
      hands: { right: { key: 'sword', power: 2 }, left: { key: 'dagger', power: 1 } },
    };
    let battle = heroNextToSkeleton(hexagonBoard(), twoBlades, { hp: 6, maxHp: 6 });
    battle = heroDoes(battle, { kind: 'strike', targetId: 's1', hand: 'right' }).battle;
    expect(
      rejectionOf(heroDoes(battle, { kind: 'strike', targetId: 's1', hand: 'right' }).events),
    ).toBe('HAND_ALREADY_STRUCK');
    battle = heroDoes(battle, { kind: 'strike', targetId: 's1', hand: 'left' }).battle;
    expect(hpOf(participantsOf(battle)[1])).toBe(3);
    expect(battle.turnWill).toBe(6);

    const shieldHand = heroNextToSkeleton();
    expect(
      rejectionOf(heroDoes(shieldHand, { kind: 'strike', targetId: 's1', hand: 'left' }).events),
    ).toBe('NO_WEAPON_IN_HAND');
  });

  it('adds one to the power when striking down from a ledge', () => {
    const battle = heroNextToSkeleton(hexagonBoard(3, { '9:8': 'ledge' }), {}, { hp: 6, maxHp: 6 });
    const after = heroDoes(battle, { kind: 'strike', targetId: 's1', hand: 'right' }).battle;
    expect(hpOf(participantsOf(after)[1])).toBe(3);
  });

  it('refuses friends and the fallen', () => {
    const battle = heroNextToSkeleton();
    expect(
      rejectionOf(heroDoes(battle, { kind: 'strike', targetId: 'hero', hand: 'right' }).events),
    ).toBe('NOT_AN_ENEMY');

    setHp(participantsOf(battle)[1], 0);
    expect(
      rejectionOf(heroDoes(battle, { kind: 'strike', targetId: 's1', hand: 'right' }).events),
    ).toBe('NOT_AN_ENEMY');
  });
});

describe('REQ-BTL-005 strike ring', () => {
  it('rings the free neighbours of the target, the attacker hex included', () => {
    const board = hexagonBoard(3, { '10:7': 'wall' });
    const start = giveTurn(
      battleWith(
        [
          hero({ columnIndex: 9, rowIndex: 8 }),
          skeleton('s1', { columnIndex: 10, rowIndex: 8 }),
          skeleton('s2', { columnIndex: 11, rowIndex: 8 }),
        ],
        board,
      ),
      ['hero', 's1', 's2'],
    );
    const ring = strikeOpened(start, 'hero', 's1').pending[0].ring;
    expect(ring).toHaveLength(4);
    expect(ring).toContainEqual({ columnIndex: 9, rowIndex: 8 });
    expect(ring).not.toContainEqual({ columnIndex: 11, rowIndex: 8 });
    expect(ring).not.toContainEqual({ columnIndex: 10, rowIndex: 7 });
  });

  it('keeps the attacker where he stands until the block window closes', () => {
    const battle = strikeOpened(heroNextToSkeleton(), 'hero', 's1');
    expect(positionOf(battle, participantsOf(battle)[0])).toEqual({ columnIndex: 9, rowIndex: 8 });
    expect(battle.pending[0].fromHex).toEqual({ columnIndex: 9, rowIndex: 8 });
  });

  it('leaves saw hexes out of the ring, so nobody strikes from a saw', () => {
    const board = hexagonBoard(3, { '9:7': 'saw' });
    const start = heroNextToSkeleton(board);
    const ring = strikeOpened(start, 'hero', 's1').pending[0].ring;
    expect(ring).toHaveLength(5);
    expect(ring).not.toContainEqual({ columnIndex: 9, rowIndex: 7 });
    expect(strikeSideHexes(start, { columnIndex: 10, rowIndex: 8 }, 'hero')).toEqual(
      expect.not.arrayContaining([{ columnIndex: 9, rowIndex: 7 }]),
    );
  });

  it('says the Will is short, not "stand next to it", when the hero is already beside the enemy', () => {
    const battle = heroNextToSkeleton();
    battle.turnWill = 5;
    expect(
      rejectionOf(heroDoes(battle, { kind: 'strike', targetId: 's1', hand: 'right' }).events),
    ).toBe('INSUFFICIENT_WILL');
  });

  it('still says to come closer when the enemy is out of reach with the Will left', () => {
    const far = giveTurn(
      battleWith(
        [hero({ columnIndex: 7, rowIndex: 8 }), skeleton('s1', { columnIndex: 11, rowIndex: 8 })],
        hexagonBoard(),
      ),
      ['hero', 's1'],
    );
    far.turnWill = 8;
    expect(
      rejectionOf(heroDoes(far, { kind: 'strike', targetId: 's1', hand: 'right' }).events),
    ).toBe('NOT_ADJACENT');
  });
});
