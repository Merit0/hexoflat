import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../commands/types';
import type { BattleCreatureView, BattleState } from './battle-state';
import {
  battleWith,
  enemyTurn,
  fieldBoulders,
  fieldLooks,
  giveTurn,
  hero,
  heroDoes,
  hexagonBoard,
  rightAnswer,
  skeleton,
} from './battle-test-setup';
import { battlefieldSeed, generateBattlefield } from './battlefield';
import { normalizeTokenIds } from '../boards/token-ids-test-setup';
import { battleBoardMapId } from './battle-field';
import { fieldOf } from './participants';
import { projectBattleForViewer } from './projection';

const T0 = 1_000;
const CENTRE = { columnIndex: 9, rowIndex: 8 };
const WEST_1 = { columnIndex: 8, rowIndex: 8 };
const WEST_3 = { columnIndex: 6, rowIndex: 8 };
const EAST_1 = { columnIndex: 10, rowIndex: 8 };
const EAST_2 = { columnIndex: 11, rowIndex: 8 };
const EAST_3 = { columnIndex: 12, rowIndex: 8 };

type Scene = {
  creatures: BattleCreatureView[];
  looks?: Record<string, 'saw' | 'oil' | 'wall'>;
  boulders?: { id: string; pos: { columnIndex: number; rowIndex: number } }[];
  first?: string;
};

function scene({ creatures, looks = {}, boulders = [], first = 'hero' }: Scene): BattleState {
  const battle = battleWith(creatures, hexagonBoard(3, looks), 'field-seed', boulders);
  return giveTurn(battle, [first, ...creatures.filter((c) => c.id !== first).map((c) => c.id)]);
}

function pushAnswered(battle: BattleState, targetId: string) {
  const opened = heroDoes(battle, { kind: 'push', targetId }, 'hero', T0);
  if (!opened.battle.task) return opened;
  const answered = heroDoes(
    opened.battle,
    { kind: 'answer-task', option: rightAnswer(opened.battle) },
    'hero',
    T0 + 1_000,
  );
  return { battle: answered.battle, events: [...opened.events, ...answered.events] };
}

function outcome(result: { battle: BattleState; events: DomainEvent[] }) {
  const { battle, events } = result;
  return {
    events: events.map(({ type, payload }) => ({ type, payload })),
    creatures: projectBattleForViewer(battle, 'heroes').creatures.map(({ id, pos, hp }) => ({
      id,
      pos,
      hp,
    })),
    pushables: pushablesOf(battle),
    task: battle.task ? { kind: battle.task.kind, creatureId: battle.task.creatureId } : null,
    turnWill: battle.turnWill,
  };
}

function pushablesOf(battle: BattleState) {
  return fieldBoulders(fieldOf(battle));
}

const SCENES: [string, () => { battle: BattleState; events: DomainEvent[] }][] = [
  [
    'hero pushes a boulder one hex',
    () =>
      pushAnswered(
        scene({
          creatures: [hero(CENTRE, { force: 2 }), skeleton('s1', WEST_3)],
          boulders: [{ id: 'rock', pos: EAST_1 }],
        }),
        'rock',
      ),
  ],
  [
    'a pushed boulder slides on oil',
    () =>
      pushAnswered(
        scene({
          creatures: [hero(CENTRE, { force: 2 }), skeleton('s1', WEST_3)],
          looks: { '11:8': 'oil' },
          boulders: [{ id: 'rock', pos: EAST_1 }],
        }),
        'rock',
      ),
  ],
  [
    'a pushed boulder stops on a saw',
    () =>
      pushAnswered(
        scene({
          creatures: [hero(CENTRE, { force: 2 }), skeleton('s1', WEST_3)],
          looks: { '11:8': 'saw' },
          boulders: [{ id: 'rock', pos: EAST_1 }],
        }),
        'rock',
      ),
  ],
  [
    'a boulder behind an enemy leaves no space',
    () =>
      pushAnswered(
        scene({
          creatures: [hero(CENTRE), skeleton('s1', EAST_1)],
          boulders: [{ id: 'rock', pos: EAST_2 }],
        }),
        's1',
      ),
  ],
  [
    'an enemy pushed on oil stops before a boulder',
    () =>
      pushAnswered(
        scene({
          creatures: [hero(CENTRE), skeleton('s1', EAST_1)],
          looks: { '11:8': 'oil' },
          boulders: [{ id: 'rock', pos: EAST_3 }],
        }),
        's1',
      ),
  ],
  [
    'an enemy pushed onto a saw',
    () =>
      pushAnswered(
        scene({ creatures: [hero(CENTRE), skeleton('s1', EAST_1)], looks: { '11:8': 'saw' } }),
        's1',
      ),
  ],
  [
    'a wall behind an enemy leaves no space',
    () =>
      pushAnswered(
        scene({ creatures: [hero(CENTRE), skeleton('s1', EAST_1)], looks: { '11:8': 'wall' } }),
        's1',
      ),
  ],
  [
    'the hero steps onto a saw',
    () =>
      heroDoes(
        scene({ creatures: [hero(CENTRE), skeleton('s1', WEST_3)], looks: { '10:8': 'saw' } }),
        { kind: 'move', hex: EAST_1 },
        'hero',
        T0,
      ),
  ],
  [
    'an enemy pushes the hero toward a saw',
    () =>
      enemyTurn(
        scene({
          creatures: [hero(CENTRE), skeleton('s1', WEST_1)],
          looks: { '10:8': 'saw' },
          first: 's1',
        }),
        T0,
      ),
  ],
];

describe('REQ-BT-05 push, oil and saw scenes with boulders play the same', () => {
  it.skip.each(SCENES)('REQ-BT-05 %s', (_, play) => {
    expect(normalizeTokenIds(outcome(play()))).toMatchSnapshot();
  });
});

function looksOf(seed: string): string {
  const { field } = generateBattlefield('crypt', seed, battleBoardMapId(seed));
  const boulders = new Set(
    fieldBoulders(field).map(({ pos }) => `${pos.columnIndex}:${pos.rowIndex}`),
  );
  return Object.entries(fieldLooks(field))
    .map(([key, look]) => `${key}=${look}${boulders.has(key) ? '+boulder' : ''}`)
    .sort()
    .join(' ');
}

describe('REQ-BT-05 generated crypt fields keep the same look', () => {
  it.skip('REQ-BT-05 sixty seeds draw the same hexes', () => {
    const looks = Array.from({ length: 60 }, (_, n) =>
      looksOf(battlefieldSeed(`look-${n}`, n % 3)),
    );
    expect(looks).toMatchSnapshot();
  });
});
