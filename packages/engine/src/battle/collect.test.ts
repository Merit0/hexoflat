import { describe, expect, it } from 'vitest';
import { battleFieldFromLooks } from './battle-layout-test-setup';
import { LOOT_TABLES } from '../content/loot-tables.content';
import { lootStreamLabel, placeLoot, rollLoot } from '../loot';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { fullBag } from '../trade/trade-test-setup';
import { AXIAL_DIRS, axialToOffset, coordinateKey, offsetToAxial } from '../utils/hex-utils';
import { battleStableKey, hexNeighbours, sameHex } from './hex-battle-geom';
import { deriveStream } from '../utils/random-seeded';
import { applyBattleCommand } from './apply-battle';
import { damageAndCheckBattleEnd } from './battle-end';
import { BATTLE_RULES } from './battle-content';
import { creatureById } from './battle-board';
import { giveTurn, hexagonBoard, hero, TEST_TOKEN_SECRET } from './battle-test-setup';
import { graveLootSource } from './grave-token-source';
import type { BattleState } from './battle-state';
import {
  ON,
  ORIGIN,
  TARGET,
  RING_OF_TARGET,
  warrior,
  king,
  fight,
  slay,
  won,
  play,
  lootAt,
  stepTo,
  expectRefused,
} from './collect-test-setup';
import { battleBoardMapId } from './battle-field';
import { moveParticipant, positionOf, setHp, participantsOf } from './participants';
import { testBattleStart } from './battle-entry-test-setup';
import { projectBattleForViewer } from './projection';

describe('REQ-LOOT-077 graves appear at the moment of victory', () => {
  it('makes one grave on each hex where an enemy died, with the table of its kind', () => {
    const state = won([
      warrior('s1', { columnIndex: 10, rowIndex: 8 }),
      warrior('s2', { columnIndex: 8, rowIndex: 9 }),
      king('k1', { columnIndex: 10, rowIndex: 10 }),
    ]);
    expect(state.phase).toBe('ended');
    expect(state.outcome).toBe('victory');
    expect(state.collect!.items).toEqual([]);
    expect(state.collect!.graves).toHaveLength(3);
    const tables = Object.fromEntries(
      state.collect!.graves.map((grave) => [coordinateKey(grave.hex), grave.tables]),
    );
    expect(tables).toEqual({
      '10:8': ['skeleton-warrior-loot'],
      '8:9': ['skeleton-warrior-loot'],
      '10:10': ['skeleton-king-loot'],
    });
    expect(state.collect!.graves.every((grave) => !grave.examined)).toBe(true);
  });

  it('announces the graves once, in the same answer as the end of the battle', () => {
    const state = fight([warrior('s1', { columnIndex: 10, rowIndex: 8 })]);
    const events = damageAndCheckBattleEnd(state, creatureById(state, 's1')!, 99);
    expect(events.map((event) => event.type)).toEqual([
      'CREATURE_DAMAGED',
      'CREATURE_FELL',
      'BATTLE_ENDED',
      'GRAVES_MARKED',
    ]);
  });

  it('never makes graves while the fight is still going or with the flag off', () => {
    const open = fight([
      warrior('s1', { columnIndex: 10, rowIndex: 8 }),
      warrior('s2', { columnIndex: 11, rowIndex: 8 }),
    ]);
    slay(open, 's1');
    expect(open.collect).toBeUndefined();
    expect(open.phase).not.toBe('ended');

    const off = testBattleStart(
      {
        id: 'b1',
        seed: 'loot-seed',
        field: battleFieldFromLooks(battleBoardMapId('b1'), hexagonBoard()),
        creatures: [hero(ORIGIN), warrior('s1', { columnIndex: 10, rowIndex: 8 })],
        tokenSecret: TEST_TOKEN_SECRET,
      },
      { ...BATTLE_RULES, graveLootEnabled: false },
    ).battle;
    slay(off, 's1');
    expect(off.phase).toBe('ended');
    expect(off.collect).toBeUndefined();
    expect(off.lootEnabled).toBeUndefined();
  });

  it('REQ-LOOT-077 refuses a step onto remains and lets the hero inspect them after victory', () => {
    const state = fight([king('k1', TARGET), warrior('s2', { columnIndex: 12, rowIndex: 8 })]);
    slay(state, 'k1');
    const moved = play(giveTurn(state, ['hero', 's2']), stepTo(TARGET));
    expect(state.collect).toBeUndefined();
    expect(moved.refused).toBe('HEX_BLOCKED');
    const view = projectBattleForViewer(moved.battle, 'heroes');
    expect(view.creatures.find(({ id }) => id === 'hero')).toMatchObject({ pos: ORIGIN });
    expect(view.creatures.find(({ id }) => id === 'k1')).toMatchObject({ hp: 0, pos: TARGET });

    slay(state, 's2');
    const inspected = play(state, lootAt(TARGET));
    expect(inspected.refused).toBeNull();
    expect(positionOf(inspected.battle, creatureById(inspected.battle, 'hero')!)).toEqual(TARGET);
  });
});

describe('REQ-LOOT-078 each killed enemy has its own remains', () => {
  it('keeps the enemy ids, cells and loot tables in death order', () => {
    const far = { columnIndex: 11, rowIndex: 8 };
    const state = fight([warrior('s1', far), king('k1', TARGET)]);
    slay(state, 'k1', 's1');
    expect(state.collect!.graves).toMatchObject([
      { id: 'k1', hex: TARGET, tables: ['skeleton-king-loot'] },
      { id: 's1', hex: far, tables: ['skeleton-warrior-loot'] },
    ]);

    const inspected = play(state, lootAt(TARGET));
    expect(inspected.refused).toBeNull();
    expect(inspected.battle.collect!.graves.map(({ examined }) => examined)).toEqual([true, false]);
  });
});

describe('REQ-LOOT-079 standing on a grave', () => {
  function standing(): BattleState {
    const state = fight([warrior('s1', TARGET)]);
    slay(state, 's1');
    moveParticipant(state, creatureById(state, 'hero')!, { ...TARGET });
    return state;
  }

  it('refuses LOOT_GRAVE on the grave under the hero until he steps off', () => {
    const state = standing();
    expectRefused(state, lootAt(TARGET), 'STANDING_ON_TARGET');
    const off = play(state, stepTo(ORIGIN));
    expect(off.refused).toBeNull();
    const looted = play(off.battle, lootAt(TARGET));
    expect(looted.refused).toBeNull();
    expect(positionOf(looted.battle, creatureById(looted.battle, 'hero')!)).toEqual(TARGET);
  });

  it('refuses LOOT_GRAVE on another grave while the hero stands on one', () => {
    const state = fight([warrior('s1', TARGET), warrior('s2', { columnIndex: 10, rowIndex: 7 })]);
    slay(state, 's1', 's2');
    moveParticipant(state, creatureById(state, 'hero')!, { ...TARGET });
    expectRefused(state, lootAt({ columnIndex: 10, rowIndex: 7 }), 'STANDING_ON_TARGET');
  });
});

describe('REQ-LOOT-080 every refusal changes nothing', () => {
  const lone = () => won([warrior('s1', TARGET)]);

  it('refuses a hex without a grave', () => {
    expectRefused(lone(), lootAt({ columnIndex: 9, rowIndex: 9 }), 'CONTAINER_EMPTY');
  });

  it('refuses a grave that is not adjacent', () => {
    const state = won([warrior('s1', { columnIndex: 11, rowIndex: 8 })]);
    expectRefused(state, lootAt({ columnIndex: 11, rowIndex: 8 }), 'NOT_ADJACENT');
  });

  it('refuses a grave that was already examined', () => {
    const looted = play(lone(), lootAt(TARGET));
    const away = play(looted.battle, stepTo(ORIGIN));
    expectRefused(away.battle, lootAt(TARGET), 'CONTAINER_EMPTY');
  });

  it('refuses with NO_ROOM_FOR_LOOT when nothing is guaranteed and no place is free', () => {
    const state = won([warrior('s1', TARGET)], { board: hexagonBoard(3, RING_OF_TARGET) });
    expectRefused(state, lootAt(TARGET), 'NO_ROOM_FOR_LOOT');
  });

  it('refuses with BAG_FULL when guaranteed drops cannot go to a full bag', () => {
    const state = won([king('k1', TARGET)], { board: hexagonBoard(3, RING_OF_TARGET) });
    expectRefused(state, lootAt(TARGET), 'BAG_FULL', fullBag());
  });

  it('refuses in the fighting phase with WRONG_PHASE', () => {
    const state = fight([warrior('s1', TARGET), warrior('s2', { columnIndex: 12, rowIndex: 8 })]);
    const result = play(state, lootAt(TARGET));
    expect(result.refused).toBe('WRONG_PHASE');
    expect(JSON.stringify(result.battle)).toBe(JSON.stringify(state));
  });

  it('refuses a dead hero', () => {
    const state = fight([
      warrior('s1', TARGET),
      hero({ columnIndex: 8, rowIndex: 8 }, { id: 'hero-2', hp: 6 }),
    ]);
    setHp(
      participantsOf(state).find((c) => c.id === 'hero-2')!,
      0,
    );
    slay(state, 's1');
    const result = applyBattleCommand(
      state,
      {
        type: 'BATTLE',
        payload: {
          kind: 'hero',
          heroId: 'hero-2',
          atMs: 0,
          action: stepTo({ columnIndex: 7, rowIndex: 8 }),
        },
      },
      ON,
    );
    expect(result.events[0].type).toBe('BATTLE_REJECTED');
  });
});

describe('REQ-LOOT-081 a successful LOOT_GRAVE', () => {
  const seedOf = (n: number) => `seed-${n}`;

  const secretOf = (seed: string) => ({ seed, mapId: TEST_TOKEN_SECRET.mapId });

  function expected(seed: string, id = 'b1') {
    const source = graveLootSource({ id, tokenSecret: secretOf(seed) }, battleStableKey(TARGET));
    const rng = deriveStream(source.seed, lootStreamLabel(source.sourceId, source.targetKey));
    const drops = rollLoot(LOOT_TABLES['skeleton-warrior-loot'], rng);
    const target = offsetToAxial(TARGET);
    return placeLoot({
      target,
      entry: offsetToAxial(ORIGIN),
      neighbours: AXIAL_DIRS.map((dir) => ({
        hex: { q: target.q + dir.q, r: target.r + dir.r },
        free: true,
      })),
      drops: [drops],
    });
  }

  it('places exactly what placeLoot gives for the same token secret', () => {
    for (let n = 0; n < 20; n++) {
      const looted = play(
        won([warrior('s1', TARGET)], { tokenSecret: secretOf(seedOf(n)) }),
        lootAt(TARGET),
      );
      const plan = expected(seedOf(n));
      if (plan.kind !== 'placed') throw new Error('expected a placement');
      expect(looted.battle.collect!.items).toEqual(
        plan.placements.map(({ hex, itemKey, amount }) => ({
          hex: axialToOffset(hex),
          itemKey,
          amount,
        })),
      );
    }
  });

  it('moves the hero onto the grave, leaves the entry hex empty and marks the grave examined', () => {
    const looted = play(won([warrior('s1', TARGET)]), lootAt(TARGET));
    expect(positionOf(looted.battle, creatureById(looted.battle, 'hero')!)).toEqual(TARGET);
    expect(looted.battle.collect!.graves[0].examined).toBe(true);
    expect(looted.battle.collect!.items.some((item) => sameHex(item.hex, ORIGIN))).toBe(false);
    expect(looted.events.map((event) => event.type)).toEqual(['CONTAINER_OPENED']);
    expect(looted.inventory!.revision).toBe(0);
  });

  it('REQ-LOOT-081 can pick up a drop beyond the grave when the entry hex has no other exit', () => {
    const dropHex = { columnIndex: 11, rowIndex: 8 };
    const entryWalls = Object.fromEntries(
      hexNeighbours(ORIGIN)
        .filter((hex) => !sameHex(hex, TARGET))
        .map((hex) => [coordinateKey(hex), 'wall'] as const),
    );
    const board = hexagonBoard(3, {
      ...RING_OF_TARGET,
      ...entryWalls,
      [coordinateKey(dropHex)]: 'floor',
    });
    const looted = play(won([king('k1', TARGET)], { board }), lootAt(TARGET));
    const pickup = { kind: 'pickup-loot', hex: dropHex } as const;
    expect(looted.refused).toBeNull();
    expect(looted.battle.collect!.items).toContainEqual(
      expect.objectContaining({ hex: dropHex, itemKey: HEXOBJECT_KEYS.COINS }),
    );
    expect(play(looted.battle, pickup, looted.inventory).refused).toBeNull();

    moveParticipant(looted.battle, creatureById(looted.battle, 'hero')!, ORIGIN);
    expectRefused(looted.battle, pickup, 'NOT_ADJACENT');
  });

  it('refuses to step back onto the examined grave', () => {
    const looted = play(won([warrior('s1', TARGET)]), lootAt(TARGET));
    const off = play(looted.battle, stepTo(ORIGIN));
    expect(off.refused).toBeNull();
    expectRefused(off.battle, stepTo(TARGET), 'HEX_BLOCKED');
  });

  it('gives the same loot for the same secret and grave, a different stream for another battle', () => {
    const seeds = Array.from({ length: 12 }, (_, n) => seedOf(n));
    const list = (id: string) =>
      seeds.map(
        (seed) =>
          play(won([king('k1', TARGET)], { tokenSecret: secretOf(seed), id }), lootAt(TARGET))
            .battle.collect!.items,
      );
    expect(list('b1')).toEqual(list('b1'));
    expect(list('b1')).not.toEqual(list('b2'));
  });
});
