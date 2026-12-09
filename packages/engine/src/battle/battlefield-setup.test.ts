import { describe, expect, it } from 'vitest';
import { battleHexLook, capableTokenAt } from './battle-field';
import { boardFieldSchema } from '../boards/board-field';
import { generateBattlefield, battlefieldSeed } from './battlefield';
import { drawWithAdvantage } from './initiative';
import { hero, TEST_TOKEN_SECRET } from './battle-test-setup';
import { battleDistance } from './hex-battle-geom';
import { createSeededRandom } from '../utils/random-seeded';
import {
  DEPLOYMENT_RULES,
  approachDirection,
  cosineTo,
  deployBattle,
  type Vector,
} from './battlefield-setup';
import { coordinateKey } from '../utils/hex-utils';
import { battleBoardMapId } from './battle-field';
import { testBattleStart } from './battle-entry-test-setup';

const SQUAD = ['skeleton-king', 'skeleton-warrior', 'skeleton-warrior', 'skeleton-archer'];
const FROM_WEST: Vector = { x: -1, y: 0 };

function deploy(seed: string, ambush: boolean, direction = FROM_WEST) {
  return deployBattle({
    battleId: 'b',
    field: generateBattlefield(
      'crypt',
      battlefieldSeed(seed, 0),
      battleBoardMapId(battlefieldSeed(seed, 0)),
    ),
    heroes: [
      hero({ columnIndex: 9, rowIndex: 8 }, { id: 'h1' }),
      hero({ columnIndex: 9, rowIndex: 8 }, { id: 'h2' }),
    ],
    members: SQUAD,
    direction,
    ambush,
  });
}

const centre = { columnIndex: 9, rowIndex: 8 };
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe('hero landing hex', () => {
  const DIRECTIONS: Vector[] = [
    { x: -1, y: 0 },
    { x: 1, y: 0 },
    { x: 0.5, y: 0.87 },
    { x: -0.5, y: 0.87 },
    { x: 0.5, y: -0.87 },
    { x: -0.5, y: -0.87 },
  ];

  it('is always an empty floor hex: never a saw, a wall or a boulder, for 300 seeds in every direction', () => {
    for (let n = 0; n < 300; n += 1) {
      for (const direction of DIRECTIONS) {
        for (const ambush of [false, true]) {
          const field = generateBattlefield(
            'crypt',
            battlefieldSeed(`landing-${n}`, 0),
            battleBoardMapId(battlefieldSeed(`landing-${n}`, 0)),
          );
          const { setup } = deployBattle({
            battleId: 'b',
            field,
            heroes: [hero({ columnIndex: 9, rowIndex: 8 }, { id: 'h1' })],
            members: ['skeleton-warrior', 'skeleton-warrior'],
            direction,
            ambush,
          });
          const spot = setup.creatures.find((creature) => creature.id === 'h1')!.pos;
          const deployed = boardFieldSchema.parse(setup.field);
          expect(battleHexLook(deployed, spot)).toBe('floor');
          expect(capableTokenAt(deployed, spot, 'pushable')).toBeNull();
        }
      }
    }
  });
});

describe('REQ-ENC-005 deployment', () => {
  it('points the approach from the squad towards the hero', () => {
    const d = approachDirection({ columnIndex: 5, rowIndex: 4 }, { columnIndex: 3, rowIndex: 4 });
    expect(d.x).toBeCloseTo(-1);
    expect(d.y).toBeCloseTo(0);
  });

  it('puts the heroes on the edge they came from and the enemies across, zones apart', () => {
    for (let n = 0; n < 50; n++) {
      const { setup, zones } = deploy(`enc-${n}`, false);
      const heroZone = new Set(zones.heroes.map(coordinateKey));
      expect(zones.enemies.some((h) => heroZone.has(coordinateKey(h)))).toBe(false);
      const [h1, h2, ...enemies] = setup.creatures;
      for (const h of [h1, h2]) {
        expect(battleDistance(h.pos, centre)).toBeGreaterThanOrEqual(
          DEPLOYMENT_RULES.heroZoneMinRing,
        );
        expect(cosineTo(h.pos, FROM_WEST)).toBeGreaterThan(DEPLOYMENT_RULES.heroZoneCos);
      }
      for (const e of enemies)
        expect(cosineTo(e.pos, FROM_WEST)).toBeLessThan(DEPLOYMENT_RULES.enemyZoneCos);
      const all = setup.creatures.map((c) => coordinateKey(c.pos));
      expect(new Set(all).size).toBe(all.length);
      expect(enemies.map((e) => e.kind)).toEqual(SQUAD);
    }
  });

  it('springs an ambush closer to the heroes and on their flanks', () => {
    const near: number[] = [];
    const far: number[] = [];
    for (let n = 0; n < 50; n++) {
      const ambush = deploy(`enc-${n}`, true).setup;
      const normal = deploy(`enc-${n}`, false).setup;
      const reach = (setup: typeof ambush) => {
        const heroes = setup.creatures.filter((c) => c.side === 'heroes');
        return mean(
          setup.creatures
            .filter((c) => c.side === 'enemies')
            .map((e) => Math.min(...heroes.map((h) => battleDistance(h.pos, e.pos)))),
        );
      };
      near.push(reach(ambush));
      far.push(reach(normal));
      for (const e of ambush.creatures.filter((c) => c.side === 'enemies')) {
        expect(cosineTo(e.pos, FROM_WEST)).toBeGreaterThanOrEqual(DEPLOYMENT_RULES.ambushCos[0]);
        expect(cosineTo(e.pos, FROM_WEST)).toBeLessThanOrEqual(DEPLOYMENT_RULES.ambushCos[1]);
      }
      expect(ambush.advantage).toBe('enemies');
      expect(normal.advantage).toBe('heroes');
    }
    expect(mean(near)).toBeLessThan(mean(far) - 1);
  });

  it('gives the favoured side the lower of two tokens in round 1, without repeats', () => {
    let favouredSum = 0;
    let plainSum = 0;
    for (let n = 0; n < 300; n++) {
      const draws = drawWithAdvantage(
        ['a', 'b', 'c', 'd'],
        new Set(['a']),
        createSeededRandom({ seed: `adv-${n}`, counter: 0 }),
      );
      expect(Object.values(draws).sort()).toEqual([1, 2, 3, 4]);
      favouredSum += draws.a;
      plainSum += draws.d;
    }
    expect(favouredSum / 300).toBeLessThan(plainSum / 300 - 0.5);
  });

  it('starts a deployed battle with the advantage only in round 1', () => {
    const { battle } = testBattleStart({
      ...deploy('enc-start', false).setup,
      tokenSecret: TEST_TOKEN_SECRET,
    });
    expect(battle.round).toBe(1);
    expect(battle.advantage).toBe('heroes');
    expect(Object.values(battle.draws).sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
