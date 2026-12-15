import { describe, expect, it } from 'vitest';
import { BATTLE_RULES } from './battle-content';
import type { BattleCreatureView, BattleState } from './battle-state';
import { type BattleHexLook } from './battle-field';
import { type BattleObjectPlacement } from './battle-layout-test-setup';
import {
  battleWith,
  fieldBoulders,
  eventTypes,
  giveTurn,
  hero,
  heroDoes,
  hexagonBoard,
  rejectionOf,
  rightAnswer,
  skeleton,
  wrongAnswer,
} from './battle-test-setup';
import { findDisplaceable, resolvePush } from './displacement';
import { positionOf, participantsOf, hpOf, fieldOf } from './participants';

const WEST_3 = { columnIndex: 6, rowIndex: 8 };
const CENTRE = { columnIndex: 9, rowIndex: 8 };
const EAST_1 = { columnIndex: 10, rowIndex: 8 };
const EAST_2 = { columnIndex: 11, rowIndex: 8 };
const EAST_3 = { columnIndex: 12, rowIndex: 8 };

const T0 = 1_000;

function scene(
  creatures: BattleCreatureView[],
  terrain: Record<string, BattleHexLook> = {},
  boulders: BattleObjectPlacement[] = [],
): BattleState {
  return giveTurn(battleWith(creatures, hexagonBoard(3, terrain), 'push-seed', boulders), [
    'hero',
    ...creatures.filter((c) => c.id !== 'hero').map((c) => c.id),
  ]);
}

function pushAndAnswer(battle: BattleState, targetId: string, right = true) {
  const opened = heroDoes(battle, { kind: 'push', targetId }, 'hero', T0).battle;
  const option = right ? rightAnswer(opened) : wrongAnswer(opened);
  return heroDoes(opened, { kind: 'answer-task', option }, 'hero', T0 + 1_000);
}

describe('REQ-BTL-008 push', () => {
  it('pushes a light enemy one hex away after a right answer, for 6 Will', () => {
    const battle = scene([hero(CENTRE), skeleton('s1', EAST_1)]);
    const opened = heroDoes(battle, { kind: 'push', targetId: 's1' }, 'hero', T0).battle;
    expect(opened.task!.kind).toBe('push');
    expect(opened.turnWill).toBe(14);
    const { battle: after, events } = heroDoes(
      opened,
      { kind: 'answer-task', option: rightAnswer(opened) },
      'hero',
      T0 + 1_000,
    );
    expect(positionOf(after, participantsOf(after)[1])).toEqual(EAST_2);
    expect(eventTypes(events)).toContain('DISPLACED');
  });

  it('keeps the Will spent and the target in place after a wrong answer', () => {
    const { battle, events } = pushAndAnswer(
      scene([hero(CENTRE), skeleton('s1', EAST_1)]),
      's1',
      false,
    );
    expect(positionOf(battle, participantsOf(battle)[1])).toEqual(EAST_1);
    expect(battle.turnWill).toBe(14);
    expect(eventTypes(events)).toContain('DISPLACE_FAILED');
  });

  it('refuses a target heavier than the force, and a push into a wall, without spending Will', () => {
    const king = skeleton('k', EAST_1, { kind: 'skeleton-king', weight: 3 });
    const heavy = heroDoes(scene([hero(CENTRE), king]), {
      kind: 'push',
      targetId: 'k',
    });
    expect(rejectionOf(heavy.events)).toBe('TOO_HEAVY');

    const walled = scene([hero(CENTRE), skeleton('s1', EAST_1)], { '11:8': 'wall' });
    const blocked = heroDoes(walled, { kind: 'push', targetId: 's1' });
    expect(rejectionOf(blocked.events)).toBe('NO_SPACE');
    expect(blocked.battle.turnWill).toBe(20);
  });

  it('slides one more hex on oil', () => {
    const { battle, events } = pushAndAnswer(
      scene([hero(CENTRE), skeleton('s1', EAST_1)], { '11:8': 'oil' }),
      's1',
    );
    expect(positionOf(battle, participantsOf(battle)[1])).toEqual(EAST_3);
    expect(events.find((e) => e.type === 'DISPLACED')!.payload).toMatchObject({ slid: true });
  });

  it('takes half a heart when pushed off a ledge', () => {
    const { battle } = pushAndAnswer(
      scene([hero(CENTRE), skeleton('s1', EAST_1)], { '10:8': 'ledge' }),
      's1',
    );
    expect(hpOf(participantsOf(battle)[1])).toBe(2);
  });

  it('keeps the strikes waiting on a pushed enemy', () => {
    let battle = scene([hero(CENTRE), skeleton('s1', EAST_1)]);
    battle = heroDoes(battle, { kind: 'strike', targetId: 's1', hand: 'right' }).battle;
    const pending = structuredClone(battle.pending);
    battle = pushAndAnswer(battle, 's1').battle;
    expect(battle.pending).toEqual(pending);
  });

  it('moves a boulder only with enough force', () => {
    const boulder = { id: 'rock', pos: EAST_1 };
    const weak = heroDoes(scene([hero(CENTRE), skeleton('s1', WEST_3)], {}, [boulder]), {
      kind: 'push',
      targetId: 'rock',
    });
    expect(rejectionOf(weak.events)).toBe('TOO_HEAVY');

    const strong = pushAndAnswer(
      scene([hero(CENTRE, { force: 2 }), skeleton('s1', WEST_3)], {}, [boulder]),
      'rock',
    );
    expect(fieldBoulders(fieldOf(strong.battle))[0].pos).toEqual(EAST_2);
  });

  it('lets an enemy push without a task', () => {
    const battle = scene([hero(EAST_1), skeleton('s1', CENTRE, { force: 2 })]);
    const actor = participantsOf(battle)[1];
    const target = findDisplaceable(battle, 'hero')!;
    const events = resolvePush(battle, actor, target, T0, BATTLE_RULES);
    expect(positionOf(battle, participantsOf(battle)[0])).toEqual(EAST_2);
    expect(battle.task).toBeUndefined();
    expect(eventTypes(events)).toEqual(['DISPLACED']);
  });
});
