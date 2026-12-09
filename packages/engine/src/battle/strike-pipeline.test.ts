import { describe, expect, it, vi } from 'vitest';
import { BATTLE_RULES } from './battle-content';
import { battleHeroStats } from './hero-stats';
import { critResolverOf, type CritContext } from './crit-resolver';
import { battleWith, enemyDoes, giveTurn, hero, skeleton, strikeOpened } from './battle-test-setup';
import {
  BaseStrikeDamage,
  FullStrikeBlock,
  resolveStrike,
  StrikeEvents,
  type StrikeContext,
} from './strike-pipeline';
import { participantsOf, handsOf, positionOf } from './participants';
import { reloadedBattle } from './battle-entry-test-setup';

function context(blocked: boolean): StrikeContext {
  const state = battleWith([
    hero({ columnIndex: 9, rowIndex: 8 }),
    skeleton('s1', { columnIndex: 10, rowIndex: 8 }),
  ]);
  const [attacker, target] = participantsOf(state);
  return {
    state,
    attacker,
    target,
    weapon: handsOf(attacker).right,
    attackerStats: battleHeroStats(attacker),
    targetStats: battleHeroStats(target),
    strike: {
      id: 'b1:strike:1',
      attackerId: attacker.id,
      targetId: target.id,
      fromHex: positionOf(state, attacker),
      ring: [],
      power: 2,
    },
    fromHex: positionOf(state, attacker),
    power: 2,
    blocked,
    shields: blocked ? [positionOf(state, attacker)] : [],
  };
}

describe('EA5 strike pipeline', () => {
  it.each([false, true])(
    'runs crit, damage, block and effects in order (blocked: %s)',
    (blocked) => {
      const order: string[] = [];
      const crit = critResolverOf('rng-chance');
      const damage = new BaseStrikeDamage(BATTLE_RULES.critMultiplier);
      const block = new FullStrikeBlock();
      const effects = new StrikeEvents();
      const resolve = vi.fn((ctx: CritContext) => {
        order.push('crit');
        return crit.resolve(ctx);
      });
      const outcome = resolveStrike(context(blocked), BATTLE_RULES, {
        crit: { id: crit.id, describe: (rating, cap) => crit.describe(rating, cap), resolve },
        damage: {
          resolve: (ctx, critical) => {
            order.push('damage');
            return damage.resolve(ctx, critical);
          },
        },
        block: {
          resolve: (ctx, amount) => {
            order.push('block');
            return block.resolve(ctx, amount);
          },
        },
        effects: {
          resolve: (ctx, result) => {
            order.push('effects');
            return effects.resolve(ctx, result);
          },
        },
      });
      expect(order).toEqual(['crit', 'damage', 'block', 'effects']);
      expect(resolve.mock.calls[0][0].rating).toBe(BATTLE_RULES.heroBaseCrit);
      expect(outcome.result).toEqual({
        critical: false,
        resolverId: 'rng-chance',
        blocked,
        damageBeforeBlock: 2,
        damageDealt: blocked ? 0 : 2,
      });
      expect(outcome.events[0].payload).toMatchObject(outcome.result);
      expect(outcome.events[1].payload).toMatchObject({ results: [outcome.result] });
    },
  );

  it('resolves a saved block window identically and records the result without needing a new roll for playback', () => {
    const start = giveTurn(
      battleWith([
        hero({ columnIndex: 9, rowIndex: 8 }),
        skeleton('s1', { columnIndex: 10, rowIndex: 8 }),
      ]),
      ['hero', 's1'],
    );
    const pending = strikeOpened(start, 'hero', 's1');
    const restored = reloadedBattle(pending);
    const run = (state: typeof pending) => enemyDoes(state, { kind: 'take-hit' }, 's1');
    expect(run(restored)).toEqual(run(pending));
    const event = run(restored).events.find((entry) => entry.type === 'STRIKE_LANDED')!;
    const recorded = JSON.parse(JSON.stringify(event)) as typeof event;
    expect(recorded.payload).toMatchObject({
      critical: false,
      resolverId: 'rng-chance',
      blocked: false,
      damageBeforeBlock: 2,
      damageDealt: 2,
    });
  });
});

describe('AG5 default crit multiplier', () => {
  it('reads the default multiplier from the battle rules', () => {
    const ctx = { ...context(false), weapon: null, power: 2 };
    expect(BATTLE_RULES.critMultiplier).toBe(2);
    expect(
      new BaseStrikeDamage(BATTLE_RULES.critMultiplier).resolve(ctx, {
        critical: true,
        detail: {},
      }),
    ).toBe(4);
    expect(new BaseStrikeDamage(3).resolve(ctx, { critical: true, detail: {} })).toBe(6);
    expect(new BaseStrikeDamage(3).resolve(ctx, { critical: false, detail: {} })).toBe(2);
  });
});
