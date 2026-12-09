import { describe, expect, it } from 'vitest';
import { sampleToken } from '../tokens/token-test-setup';
import { healBlockedStrike } from './heal-on-block';
import {
  battleWith,
  enemyDoes,
  giveTurn,
  hero,
  heroDoes,
  skeleton,
  strikeOpened,
} from './battle-test-setup';
import { hpOf, participantsOf, handsOf, setHp, bagOf, setBag } from './participants';
import { reloadedBattle } from './battle-entry-test-setup';

function blocked() {
  const before = giveTurn(
    battleWith([
      hero({ columnIndex: 9, rowIndex: 8 }, { hp: 2 }),
      skeleton('enemy', { columnIndex: 10, rowIndex: 8 }),
    ]),
    ['enemy', 'hero'],
  );
  const opened = strikeOpened(before, 'enemy', 'hero');
  return heroDoes(opened, { kind: 'place-shield', hex: { columnIndex: 10, rowIndex: 8 } }).battle;
}

describe('heal-on-block characterization', () => {
  it('an ordinary successful block prevents damage without healing or spending hero Will', () => {
    const before = blocked();
    const result = heroDoes(before, { kind: 'reaction-timeout' });
    const resolved =
      result.battle.reaction?.stage === 'aim'
        ? enemyDoes(result.battle, { kind: 'aim', hex: { columnIndex: 10, rowIndex: 8 } }, 'enemy')
        : result;
    expect(hpOf(participantsOf(resolved.battle)[0])).toBe(2);
    expect(resolved.battle.turnWill).toBe(before.reaction!.resume.turnWill);
    expect(resolved.events.some((event) => event.type === 'CREATURE_HEALED')).toBe(false);
    expect(hpOf(participantsOf(before)[0])).toBe(2);
  });
});

function withBonus(value: number) {
  const state = blocked();
  handsOf(participantsOf(state)[0]).left!.token = sampleToken({
    type: 'shield',
    name: { kind: 'noun', noun: 'shield' },
    attributes: [{ key: 'heal-on-block', value }],
  });
  return state;
}

function resolveBlock(state: ReturnType<typeof blocked>, hit = false) {
  const result = heroDoes(state, { kind: hit ? 'take-hit' : 'reaction-timeout' });
  return result.battle.reaction?.stage === 'aim'
    ? enemyDoes(result.battle, { kind: 'aim', hex: { columnIndex: 10, rowIndex: 8 } }, 'enemy')
    : result;
}

describe('shield healing on a successful block', () => {
  it.each([1, 2, 3, 4, 9])(
    'heals %s half-hearts, capped at four, once per blocked strike',
    (value) => {
      const before = withBonus(value);
      const result = resolveBlock(before);
      expect(hpOf(participantsOf(result.battle)[0])).toBe(2 + Math.min(4, value));
      expect(result.events.filter((event) => event.type === 'CREATURE_HEALED')).toEqual([
        {
          type: 'CREATURE_HEALED',
          payload: {
            creatureId: 'hero',
            healed: Math.min(4, value),
            hp: 2 + Math.min(4, value),
            source: 'heal-on-block',
          },
        },
      ]);
      expect(hpOf(participantsOf(before)[0])).toBe(2);
      const loaded = reloadedBattle(result.battle);
      const repeated = heroDoes(loaded, { kind: 'reaction-timeout' });
      expect(hpOf(participantsOf(repeated.battle)[0])).toBe(hpOf(participantsOf(result.battle)[0]));
      expect(repeated.events.some((event) => event.type === 'CREATURE_HEALED')).toBe(false);
    },
  );

  it('clamps to maximum health and emits nothing when already full', () => {
    const state = withBonus(4);
    setHp(participantsOf(state)[0], 5);
    const result = resolveBlock(state);
    expect(hpOf(participantsOf(result.battle)[0])).toBe(6);
    expect(result.events.find((event) => event.type === 'CREATURE_HEALED')?.payload).toMatchObject({
      healed: 1,
    });
    setHp(participantsOf(state)[0], 6);
    expect(resolveBlock(state).events.some((event) => event.type === 'CREATURE_HEALED')).toBe(
      false,
    );
  });

  it('does not heal when taking a hit, removing shields or carrying the bonus in the bag', () => {
    const state = withBonus(4);
    expect(hpOf(participantsOf(resolveBlock(state, true).battle)[0])).toBe(0);
    const removed = heroDoes(state, {
      kind: 'remove-shield',
      hex: { columnIndex: 10, rowIndex: 8 },
    });
    expect(hpOf(participantsOf(removed.battle)[0])).toBe(2);
    setBag(participantsOf(state)[0], [
      ...bagOf(participantsOf(state)[0]),
      handsOf(participantsOf(state)[0]).left!,
    ]);
    handsOf(participantsOf(state)[0]).left = { key: 'wooden-shield', shieldCapacity: 1 };
    expect(hpOf(participantsOf(resolveBlock(state).battle)[0])).toBe(2);
  });

  it('ignores a bonus on the weapon and saves the pending shield before resolution', () => {
    const state = withBonus(4);
    const loaded = reloadedBattle(state);
    expect(hpOf(participantsOf(resolveBlock(loaded).battle)[0])).toBe(6);
    handsOf(participantsOf(state)[0]).right!.token = handsOf(participantsOf(state)[0]).left!.token;
    handsOf(participantsOf(state)[0]).left!.token = undefined;
    expect(hpOf(participantsOf(resolveBlock(state).battle)[0])).toBe(2);
  });

  it('does not heal enemies, dead targets or zero-power blocks and caps two shields together', () => {
    const actor = participantsOf(withBonus(4))[0];
    const resolution = {
      blocked: true,
      damageBeforeBlock: 2,
      damageDealt: 0,
      critical: false,
      resolverId: 'rng-chance' as const,
    };
    handsOf(actor).right = structuredClone(handsOf(actor).left);
    expect(healBlockedStrike(actor, resolution)[0].payload).toMatchObject({ healed: 4 });
    setHp(actor, 2);
    expect(healBlockedStrike(actor, { ...resolution, damageBeforeBlock: 0 })).toEqual([]);
    actor.side = 'enemies';
    expect(healBlockedStrike(actor, resolution)).toEqual([]);
    actor.side = 'heroes';
    setHp(actor, 0);
    expect(healBlockedStrike(actor, resolution)).toEqual([]);
  });
});
