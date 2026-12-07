import { describe, expect, it } from 'vitest';
import { applyBattleCommand } from './apply-battle';
import { battleStateSchema, type BattleState } from './battle-state';
import {
  battleWith,
  fieldBoulders,
  fieldLooks,
  giveTurn,
  hero,
  heroDoes,
  skeleton,
  strikeOpened,
  TEST_TOKEN_SECRET,
} from './battle-test-setup';
import { king, lootAt, play, TARGET, won } from './collect-test-setup';
import { savedBeforeBoardField, savedBeforeFrameCoordinates } from './legacy-battle-test-setup';
import { BATTLE_CENTRE } from './hex-battle-geom';

const EAST = { columnIndex: 10, rowIndex: 8 };

function blocking(): BattleState {
  const opened = strikeOpened(
    giveTurn(battleWith([hero(BATTLE_CENTRE), skeleton('enemy', EAST)]), ['enemy', 'hero']),
    'enemy',
    'hero',
  );
  return heroDoes(opened, { kind: 'place-shield', hex: opened.pending[0].ring[0] }).battle;
}

function looted(): BattleState {
  return play(won([king('k1', TARGET)], { tokenSecret: TEST_TOKEN_SECRET }), lootAt(TARGET)).battle;
}

describe('REQ-BT-07 an open battle saved before the frame coordinates', () => {
  it.each([
    ['a block window with a placed shield', blocking],
    ['a collection phase with an opened grave and loot on the ground', looted],
  ])('REQ-BT-07 reads %s into the same battle', (_, make) => {
    const current = make();
    const saved = savedBeforeFrameCoordinates(current);
    const text = JSON.stringify(saved);
    expect(text).not.toContain('columnIndex');
    const { board } = saved as { board: Record<string, string> };
    expect(Object.keys(board).every((key) => key.includes(','))).toBe(true);
    expect(battleStateSchema.parse(saved)).toEqual(battleStateSchema.parse(current));
  });

  it('REQ-BT-07 continues a read battle exactly like the battle it was saved from', () => {
    const current = blocking();
    expect(current.placedShields).toHaveLength(1);
    expect(current.reaction?.stage).toBe('block');
    const read = battleStateSchema.parse(savedBeforeFrameCoordinates(current));
    const command = {
      type: 'BATTLE' as const,
      payload: {
        kind: 'hero' as const,
        heroId: 'hero',
        atMs: 0,
        action: { kind: 'take-hit' as const },
      },
    };
    const fromRead = applyBattleCommand(read, command);
    const fromCurrent = applyBattleCommand(current, command);
    expect(fromRead.events).toEqual(fromCurrent.events);
    expect(fromRead.battle).toEqual(fromCurrent.battle);
  });

  it('REQ-BT-07 reads a hand-written old battle with axial hexes and comma keys', () => {
    const old = battleWith([hero(BATTLE_CENTRE), skeleton('enemy', EAST)]);
    const written = {
      ...(savedBeforeBoardField(old) as BattleState),
      board: { '0,0': 'floor', '1,0': 'floor', '-1,1': 'saw' },
      creatures: old.creatures.map((creature, index) => ({
        ...creature,
        pos: index === 0 ? { q: 0, r: 0 } : { q: 1, r: 0 },
      })),
      boulders: [{ id: 'boulder-1', pos: { q: -1, r: 1 } }],
    };
    const read = battleStateSchema.parse(written);
    expect(fieldLooks(read.field)).toEqual({ '9:8': 'floor', '10:8': 'floor', '8:9': 'saw' });
    expect(read.creatures.map((creature) => creature.pos)).toEqual([BATTLE_CENTRE, EAST]);
    expect(fieldBoulders(read.field)).toEqual([
      { id: 'boulder-1', pos: { columnIndex: 8, rowIndex: 9 } },
    ]);
  });
});
