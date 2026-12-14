import { testItemToken } from '../tokens/item-token-test-setup';
import { describe, expect, it } from 'vitest';
import { BATTLE_RULES } from './battle-content';
import type { BattleState } from './battle-state';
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
import { shieldsOf, handsOf, participantsOf, hpOf, positionOf } from './participants';

const EAST = { columnIndex: 10, rowIndex: 8 };
const SOUTH = { columnIndex: 9, rowIndex: 9 };
const WEST = { columnIndex: 8, rowIndex: 8 };

function heroUnderAttack(heroOverrides = {}): BattleState {
  const start = giveTurn(
    battleWith([
      hero({ columnIndex: 9, rowIndex: 8 }, heroOverrides),
      skeleton('s1', { columnIndex: 10, rowIndex: 8 }),
    ]),
    ['s1', 'hero'],
  );
  return enemyTurn(start).battle;
}

function aimAt(battle: BattleState, hex: IHexCoordinates) {
  return enemyDoes(battle, { kind: 'aim', hex });
}

describe('REQ-BTL-006 block window', () => {
  it('opens the moment the enemy picks the hero, and the hero acts out of turn', () => {
    const battle = heroUnderAttack();
    expect(battle.phase).toBe('defend');
    expect(battle.activeId).toBe('hero');
    expect(battle.reaction).toMatchObject({ stage: 'block', attackerId: 's1' });
    expect(battle.reaction!.deadlineMs - 0).toBeGreaterThan(0);
  });

  it('blocks without spending any Will', () => {
    const battle = heroDoes(heroUnderAttack(), { kind: 'place-shield', hex: EAST }).battle;
    expect(battle.turnWill).toBe(0);
    expect(shieldsOf(battle)).toEqual([EAST]);
  });

  it('lets the enemy choose from where to strike once the shields are down, and blocks the shielded side', () => {
    let battle = heroUnderAttack();
    handsOf(participantsOf(battle).find((creature) => creature.side === 'heroes')!).left!.token = {
      ...testItemToken('hero', 'block', 'shield')!,
      attributes: [{ key: 'shield', value: 1 }],
    };
    battle = heroDoes(battle, { kind: 'place-shield', hex: EAST }).battle;
    battle = heroDoes(battle, { kind: 'place-shield', hex: WEST }).battle;
    const done = heroDoes(battle, { kind: 'reaction-timeout' });
    expect(eventTypes(done.events)).toEqual(['REACTION_AIMING']);
    expect(done.battle.activeId).toBe('s1');
    expect(done.battle.reaction!.stage).toBe('aim');

    const { battle: after, events } = aimAt(done.battle, EAST);
    expect(hpOf(participantsOf(after)[0])).toBe(6);
    expect(after.reaction).toBeUndefined();
    expect(after.pending).toEqual([]);
    expect(after.activeId).toBe('s1');
    const resolved = events.find((e) => e.type === 'STRIKES_RESOLVED')!.payload as {
      results: { outcome: string }[];
      burnedShields: unknown[];
    };
    expect(resolved.results.map((r) => r.outcome)).toEqual(['blocked']);
    expect(resolved.burnedShields).toEqual([EAST, WEST]);
  });

  it('lets a strike from an unshielded side through, and the enemy walks there', () => {
    let battle = heroUnderAttack();
    handsOf(participantsOf(battle).find((creature) => creature.side === 'heroes')!).left!.token = {
      ...testItemToken('hero', 'block', 'shield')!,
      attributes: [{ key: 'shield', value: 1 }],
    };
    battle = heroDoes(battle, { kind: 'place-shield', hex: EAST }).battle;
    const aiming = heroDoes(battle, { kind: 'reaction-timeout' }).battle;
    const { battle: after, events } = aimAt(aiming, SOUTH);
    expect(hpOf(participantsOf(after)[0])).toBe(4);
    expect(positionOf(after, participantsOf(after)[1])).toEqual(SOUTH);
    expect(eventTypes(events)).toContain('CREATURE_MOVED');
  });

  it('refuses an aim off the ring and any other action while the enemy aims', () => {
    const aiming = heroDoes(
      heroDoes(heroUnderAttack(), { kind: 'place-shield', hex: EAST }).battle,
      { kind: 'reaction-timeout' },
    ).battle;
    expect(rejectionOf(aimAt(aiming, { columnIndex: 16, rowIndex: 13 }).events)).toBe(
      'NOT_AN_OPTION',
    );
    expect(rejectionOf(enemyDoes(aiming, { kind: 'end-turn' }).events)).toBe('AIM_PENDING');
  });

  it('hits at once, from where the enemy stands, when the hero takes the hit without a shield', () => {
    const battle = heroUnderAttack();
    const { battle: after, events } = heroDoes(battle, { kind: 'take-hit' });
    expect(hpOf(participantsOf(after)[0])).toBe(4);
    expect(after.activeId).toBe('s1');
    expect(after.phase).toBe('act');
    expect(eventTypes(events)).toContain('STRIKES_RESOLVED');
  });

  it('counts the shields standing when the five seconds run out, and takes the hit if there are none', () => {
    const idle = heroDoes(heroUnderAttack(), { kind: 'reaction-timeout' }, 'hero', 5000).battle;
    expect(hpOf(participantsOf(idle)[0])).toBe(4);

    const shielded = heroDoes(heroUnderAttack(), { kind: 'place-shield', hex: EAST }).battle;
    const aiming = heroDoes(shielded, { kind: 'reaction-timeout' }, 'hero', 5000).battle;
    expect(aiming.reaction!.stage).toBe('aim');
    const late = enemyDoes(aiming, { kind: 'reaction-timeout' }, 's1', 10_000);
    expect(hpOf(participantsOf(late.battle)[0])).toBe(6);
  });

  it('caps shields at the capacity of the shield in hand', () => {
    let battle = heroUnderAttack();
    handsOf(participantsOf(battle).find((creature) => creature.side === 'heroes')!).left!.token = {
      ...testItemToken('hero', 'block', 'shield')!,
      attributes: [{ key: 'shield', value: 1 }],
    };
    battle = heroDoes(battle, { kind: 'place-shield', hex: EAST }).battle;
    battle = heroDoes(battle, { kind: 'place-shield', hex: SOUTH }).battle;
    expect(rejectionOf(heroDoes(battle, { kind: 'place-shield', hex: WEST }).events)).toBe(
      'SHIELD_CAPACITY_REACHED',
    );
  });

  it('does not open a block window without a shield in hand', () => {
    const noShield = heroUnderAttack({ hands: { right: { key: 'sword', power: 2 }, left: null } });
    expect(noShield.reaction).toBeUndefined();
    expect(noShield.phase).not.toBe('defend');
    expect(noShield.pending).toHaveLength(0);
  });

  it('refuses shields off the ring', () => {
    const battle = heroUnderAttack();
    expect(
      rejectionOf(
        heroDoes(battle, { kind: 'place-shield', hex: { columnIndex: 11, rowIndex: 8 } }).events,
      ),
    ).toBe('NOT_IN_RING');
  });

  it('takes a raised shield back at no cost', () => {
    let battle = heroDoes(heroUnderAttack(), { kind: 'place-shield', hex: EAST }).battle;
    battle = heroDoes(battle, { kind: 'remove-shield', hex: EAST }).battle;
    expect(shieldsOf(battle)).toEqual([]);
  });

  it('keeps defend and act apart', () => {
    const battle = heroUnderAttack();
    expect(rejectionOf(heroDoes(battle, { kind: 'move', hex: WEST }).events)).toBe('WRONG_PHASE');
  });
});

describe('REQ-BTL-006 block window: who may act and until when', () => {
  it('keeps the attacker standing still while the defender decides', () => {
    const battle = heroUnderAttack();
    const attempts = [
      { kind: 'move', hex: { columnIndex: 10, rowIndex: 9 } },
      { kind: 'strike', targetId: 'hero', hand: 'right' },
      { kind: 'end-turn' },
      { kind: 'undo-step' },
    ] as const;
    for (const action of attempts) {
      const refused = enemyDoes(battle, action);
      expect(rejectionOf(refused.events)).toBe('NOT_YOUR_TURN');
      expect(refused.battle).toBe(battle);
    }
    expect(rejectionOf(enemyTurn(battle).events)).toBe('NOT_YOUR_TURN');
  });

  it('refuses shields and the aim once the five seconds are over (REQ-BTL-022)', () => {
    const battle = heroUnderAttack();
    const late = battle.reaction!.deadlineMs + BATTLE_RULES.networkGraceMs + 1;
    expect(
      rejectionOf(heroDoes(battle, { kind: 'place-shield', hex: EAST }, 'hero', late).events),
    ).toBe('WINDOW_CLOSED');
    expect(
      heroDoes(battle, { kind: 'reaction-timeout' }, 'hero', late).battle.reaction,
    ).toBeUndefined();
    expect(
      hpOf(participantsOf(heroDoes(battle, { kind: 'take-hit' }, 'hero', late).battle)[0]),
    ).toBe(4);

    const placed = heroDoes(battle, { kind: 'place-shield', hex: EAST }, 'hero', 100).battle;
    const aiming = heroDoes(placed, { kind: 'reaction-timeout' }, 'hero', 100).battle;
    const lateAim = aiming.reaction!.deadlineMs + BATTLE_RULES.networkGraceMs + 1;
    expect(rejectionOf(enemyDoes(aiming, { kind: 'aim', hex: SOUTH }, 's1', lateAim).events)).toBe(
      'WINDOW_CLOSED',
    );
    expect(
      enemyDoes(aiming, { kind: 'reaction-timeout' }, 's1', lateAim).battle.reaction,
    ).toBeUndefined();
  });
});
