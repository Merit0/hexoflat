import { reloadedBattle } from './battle-entry-test-setup';
import { describe, expect, it } from 'vitest';
import { BATTLE_RULES } from './battle-content';
import { battleWith, giveTurn, hero, skeleton, strikeOpened } from './battle-test-setup';
import { projectBattleEvent, projectBattleForViewer } from './projection';
import { nextEnemyAction } from './ai/enemy-ai';
import { issueTask } from './timed-task';

function heroStruckSkeleton() {
  const battle = giveTurn(
    battleWith([
      hero({ columnIndex: 9, rowIndex: 8 }),
      skeleton('s1', { columnIndex: 10, rowIndex: 8 }),
    ]),
    ['hero', 's1'],
  );
  const opened = strikeOpened(battle, 'hero', 's1');
  const dealt = {
    type: 'STRIKE_DEALT',
    payload: { attackerId: 'hero', fromHex: opened.pending[0].fromHex },
  };
  return { battle: opened, events: [dealt] };
}

describe('REQ-BTL-013 projection hides the side of strikes', () => {
  it('shows the side only to the side that struck', () => {
    const { battle } = heroStruckSkeleton();
    expect(projectBattleForViewer(battle, 'enemies').pending[0].fromHex).toBeNull();
    expect(projectBattleForViewer(battle, 'heroes').pending[0].fromHex).toEqual({
      columnIndex: 9,
      rowIndex: 8,
    });
    expect(projectBattleForViewer(battle, 'enemies').pending[0].ring).toHaveLength(6);
    expect('seed' in projectBattleForViewer(battle, 'heroes')).toBe(false);
  });

  it('strips the side from the strike event for the other side', () => {
    const { battle, events } = heroStruckSkeleton();
    const dealt = events.find((e) => e.type === 'STRIKE_DEALT')!;
    expect(
      (projectBattleEvent(battle, dealt, 'enemies').payload as { fromHex: unknown }).fromHex,
    ).toBeNull();
    expect(projectBattleEvent(battle, dealt, 'heroes')).toBe(dealt);
  });

  it('gives the enemy the same decisions whatever the hidden side is', () => {
    const { battle } = heroStruckSkeleton();
    const twin = reloadedBattle(battle);
    twin.pending[0].fromHex = { columnIndex: 9, rowIndex: 7 };
    const a = nextEnemyAction(projectBattleForViewer(battle, 'enemies'), BATTLE_RULES);
    const b = nextEnemyAction(projectBattleForViewer(twin, 'enemies'), BATTLE_RULES);
    expect(a).toEqual(b);
  });
});

describe('the projection keeps secrets of the server out of the client', () => {
  it('hides the answer of a task, the seed, the history, the wounds and the enemy bag', () => {
    const base = battleWith([
      hero({ columnIndex: 9, rowIndex: 8 }),
      skeleton(
        's1',
        { columnIndex: 10, rowIndex: 8 },
        { bag: [{ key: 'health-potion', usePrice: 2, heal: 2 }] },
      ),
    ]);
    const battle = Object.assign(base, {
      taskHistory: { saw: [true] },
      wounds: { hero: [{ columnIndex: 10, rowIndex: 8 }] },
      turnClockMs: 9,
    });
    issueTask(battle, 'saw', 'hero', 1000, BATTLE_RULES);
    battle.task!.answer = 4242;
    const seen = projectBattleForViewer(battle, 'heroes');
    const text = JSON.stringify(seen);
    expect(seen.task?.answer).toBe(0);
    expect(text).not.toContain('4242');
    expect(text).not.toContain(battle.seed);
    expect(seen).not.toHaveProperty('seed');
    expect(seen).not.toHaveProperty('taskHistory');
    expect(seen).not.toHaveProperty('wounds');
    expect(seen).not.toHaveProperty('turnClockMs');
    expect(seen.creatures.find((c) => c.id === 's1')!.bag).toEqual([]);
    expect(projectBattleForViewer(battle, 'enemies').creatures[0].bag).toEqual([]);
  });
});
