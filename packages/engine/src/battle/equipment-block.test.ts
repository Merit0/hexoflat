import { setEquipment } from './participants';
import { testItemToken } from '../tokens/item-token-test-setup';
import { battleHeroStats } from './hero-stats';
import { heroDoes } from './battle-test-setup';
import { describe, expect, it } from 'vitest';
import { BATTLE_RULES } from './battle-content';
import { shieldCapacity } from './defend';
import { battleItem } from './battle-catalogue';
import {
  battleWith,
  hero,
  skeleton,
  giveTurn,
  strikeOpened,
  enemyDoes,
  hexagonBoard,
} from './battle-test-setup';
import {
  setHand,
  setBag,
  handsOf,
  hpOf,
  participantsOf,
  setHands,
  shieldsOf,
} from './participants';
import { reloadedBattle } from './battle-entry-test-setup';

describe('A10 canonical block', () => {
  it('uses the canonical base for legacy hands and ignores the bag', () => {
    const actor = participantsOf(
      battleWith([
        hero({ columnIndex: 9, rowIndex: 8 }),
        skeleton('enemy', { columnIndex: 10, rowIndex: 8 }),
      ]),
    )[0];
    setBag(actor, [battleItem('king-shield')]);
    expect(shieldCapacity(actor, BATTLE_RULES)).toBe(1);
    setHand(actor, 'left', null);
    expect(shieldCapacity(actor, BATTLE_RULES)).toBe(0);
  });
  it('preserves full blocking of a stronger ledge strike', () => {
    const state = giveTurn(
      battleWith(
        [
          hero({ columnIndex: 9, rowIndex: 8 }),
          skeleton(
            'target',
            { columnIndex: 10, rowIndex: 8 },
            { hands: { right: null, left: battleItem('bone-buckler') } },
          ),
        ],
        hexagonBoard(3, { '9:8': 'ledge' }),
      ),
      ['hero', 'target'],
    );
    const pending = strikeOpened(state, 'hero', 'target');
    const raised = enemyDoes(
      pending,
      { kind: 'place-shield', hex: { columnIndex: 9, rowIndex: 8 } },
      'target',
    ).battle;
    expect(
      hpOf(participantsOf(enemyDoes(raised, { kind: 'reaction-timeout' }, 'target').battle)[1]),
    ).toBe(3);
  });
});

function shield(value = 0) {
  return {
    key: 'wooden-shield',
    token: {
      ...testItemToken('hero', `shield-${value}`, 'shield')!,
      attributes: value ? [{ key: 'shield', value }] : [],
    },
  };
}

describe('A10 equipped Block attribute', () => {
  it.each([0, 1, 2, 9])('resolves base plus %s sides, capped at six', (value) => {
    const actor = participantsOf(
      battleWith([
        hero({ columnIndex: 9, rowIndex: 8 }),
        skeleton('enemy', { columnIndex: 10, rowIndex: 8 }),
      ]),
    )[0];
    setHand(actor, 'left', shield(value));
    expect(shieldCapacity(actor, BATTLE_RULES)).toBe(Math.min(6, 1 + value));
    expect(battleHeroStats(actor).blockSides).toBe(Math.min(6, 1 + value));
  });
  it('ignores the bag and requires a held shield even for a legacy bonus on armor', () => {
    const actor = participantsOf(
      battleWith([
        hero({ columnIndex: 9, rowIndex: 8 }),
        skeleton('enemy', { columnIndex: 10, rowIndex: 8 }),
      ]),
    )[0];
    setBag(actor, [shield(2)]);
    setHand(actor, 'left', null);
    setEquipment(actor, [{ key: 'armor', token: shield(2).token }]);
    expect(shieldCapacity(actor, BATTLE_RULES)).toBe(0);
    setEquipment(actor, []);
    setHand(actor, 'left', shield());
    expect(shieldCapacity(actor, BATTLE_RULES)).toBe(1);
  });
  it('sums two shields and refreshes immediately after replacement/removal and save/load', () => {
    const state = battleWith([
      hero({ columnIndex: 9, rowIndex: 8 }),
      skeleton('enemy', { columnIndex: 10, rowIndex: 8 }),
    ]);
    const actor = participantsOf(state)[0];
    setHands(actor, { right: shield(2), left: shield(2) });
    expect(shieldCapacity(actor, BATTLE_RULES)).toBe(6);
    setHand(actor, 'left', shield(1));
    expect(shieldCapacity(actor, BATTLE_RULES)).toBe(5);
    setHand(actor, 'right', null);
    expect(shieldCapacity(actor, BATTLE_RULES)).toBe(2);
    const loaded = reloadedBattle(state);
    expect(shieldCapacity(participantsOf(loaded)[0], BATTLE_RULES)).toBe(2);
    setHand(participantsOf(loaded)[0], 'left', null);
    expect(shieldCapacity(participantsOf(loaded)[0], BATTLE_RULES)).toBe(0);
  });
  it('accepts the last permitted side and refuses one more without mutation', () => {
    const state = giveTurn(
      battleWith([
        hero({ columnIndex: 9, rowIndex: 8 }),
        skeleton('enemy', { columnIndex: 10, rowIndex: 8 }),
      ]),
      ['enemy', 'hero'],
    );
    setHand(participantsOf(state)[0], 'left', shield(1));
    let next = strikeOpened(state, 'enemy', 'hero');
    next = heroDoes(next, { kind: 'place-shield', hex: { columnIndex: 10, rowIndex: 8 } }).battle;
    next = heroDoes(next, { kind: 'place-shield', hex: { columnIndex: 9, rowIndex: 9 } }).battle;
    const denied = heroDoes(next, { kind: 'place-shield', hex: { columnIndex: 8, rowIndex: 9 } });
    expect(denied.events).toContainEqual({
      type: 'BATTLE_REJECTED',
      payload: { rejected: 'SHIELD_CAPACITY_REACHED', action: 'place-shield' },
    });
    expect(shieldsOf(denied.battle)).toEqual(shieldsOf(next));
  });
});
