import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../commands/types';
import { normalizeTokenIds } from '../boards/token-ids-test-setup';
import { heroBattleCreature } from '../squads/squad-battle';
import { BATTLE_RULES } from './battle-content';
import { enemyCreature } from './battle-catalogue';
import { battleBoardMapId } from './battle-field';
import { battlefieldSeed, generateBattlefield } from './battlefield';
import { deployBattle } from './battlefield-setup';
import { simulateBattle, SIM_TOKEN_SECRET } from './battle-sim-test-setup';
import { hero } from './battle-test-setup';
import { BATTLE_CENTRE } from './hex-battle-geom';

const SEEDS = ['part-0', 'part-1', 'part-2', 'part-3'];
const SQUADS = [
  ['skeleton-warrior', 'skeleton-warrior'],
  ['skeleton-archer', 'skeleton-warrior'],
  ['skeleton-king', 'skeleton-warrior'],
  ['skeleton-warrior', 'skeleton-archer', 'skeleton-warrior'],
];
const DIRECTIONS = [
  { x: -1, y: 0 },
  { x: 0.6, y: 0.8 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
];

function deployed(seed: string, index: number) {
  const fieldSeed = battlefieldSeed(seed, 0);
  const field = generateBattlefield('crypt', fieldSeed, battleBoardMapId(fieldSeed));
  return deployBattle({
    battleId: `battle-${seed}`,
    field,
    heroes: [
      hero(BATTLE_CENTRE, {
        id: 'hero-a',
        hp: 5,
        maxHp: 8,
        hands: {
          right: { key: 'sword', power: 2 },
          left: { key: 'health-bottle', heal: 2, usePrice: 3 },
        },
      }),
    ],
    members: SQUADS[index],
    direction: DIRECTIONS[index],
    ambush: index % 2 === 1,
  });
}

function simulated(seed: string, index: number) {
  const events: DomainEvent[] = [];
  const outcome = simulateBattle(deployed(seed, index).setup, {
    rules: BATTLE_RULES,
    tokenSecret: SIM_TOKEN_SECRET,
    onEvents: (batch) => events.push(...batch),
  });
  return { outcome, events: events.map(({ type, payload }) => ({ type, payload })) };
}

describe('REQ-BT-05 participants keep the same battles before the participants module', () => {
  it.skip.each(SEEDS.map((seed, index) => [seed, index] as const))(
    'REQ-BT-05 seed %s simulates the same events',
    (seed, index) => {
      expect(JSON.stringify(normalizeTokenIds(simulated(seed, index)), null, 1)).toMatchSnapshot();
    },
  );

  it('REQ-BT-05 the simulated battles cover steps, strikes, hearts lost and a potion', () => {
    const types = new Set(
      SEEDS.flatMap((seed, index) => simulated(seed, index).events.map((e) => e.type)),
    );
    for (const type of ['CREATURE_MOVED', 'STRIKE_DEALT', 'CREATURE_DAMAGED', 'ITEM_USED'])
      expect(types).toContain(type);
  });

  it.skip('REQ-BT-05 participants are built with the same fields in the same order', () => {
    const built = {
      hero: heroBattleCreature({
        id: 'hero-a',
        hearts: 2.5,
        maxHearts: 4,
        weapon: { key: 'sword' },
        shield: null,
        bag: [{ key: 'health-bottle' }],
      }),
      enemy: enemyCreature('skeleton-warrior', 'battle:x:t1', { columnIndex: 4, rowIndex: 5 }),
      deployed: SEEDS.map((seed, index) => deployed(seed, index).setup.creatures),
    };
    expect(JSON.stringify(normalizeTokenIds(built), null, 1)).toMatchSnapshot();
  });
});
