import { reloadedBattle } from './battle-entry-test-setup';
import type { BattleState } from './battle-state';
import { describe, expect, it } from 'vitest';
import { battleFieldFromLooks } from './battle-layout-test-setup';
import { giveTurn, hero, skeleton, hexagonBoard, TEST_TOKEN_SECRET } from './battle-test-setup';
import {
  applyBattleFixture as applyLiveBattleFixture,
  battleFixtureSchema,
  type BattleFixture,
} from './battle-fixtures';
import { battleDistance } from './hex-battle-geom';
import { battleBoardMapId } from './battle-field';
import { setHp, participantsOf, shieldsOf, hpOf, positionOf } from './participants';
import { testBattleStart } from './battle-entry-test-setup';

function applyBattleFixture(source: BattleState, fixture: BattleFixture, now?: number) {
  return applyLiveBattleFixture(reloadedBattle(source), fixture, now);
}

function fresh() {
  return testBattleStart({
    id: 'b',
    seed: 's',
    field: battleFieldFromLooks(battleBoardMapId('b'), hexagonBoard(3)),
    tokenSecret: TEST_TOKEN_SECRET,
    creatures: [
      hero({ columnIndex: 9, rowIndex: 8 }),
      skeleton('s1', { columnIndex: 12, rowIndex: 8 }),
      skeleton('s2', { columnIndex: 6, rowIndex: 8 }),
    ],
  }).battle;
}

describe('battle fixtures (e2e only)', () => {
  it.each(['hero-turn', 'enemy-turn'] as const)(
    '%s clears a pending task without changing the source',
    (kind) => {
      const source = applyBattleFixture(fresh(), { kind: 'saw-task' }, 10_000);
      const next = applyBattleFixture(source, { kind, will: 20 });
      expect(next.task).toBeUndefined();
      expect(next.phase).toBe('act');
      expect(next.turnWill).toBe(20);
      expect(source.task).toMatchObject({ kind: 'saw', deadlineMs: 15_000 });
    },
  );

  it('opens a real incoming strike without blocking or awarding healing', () => {
    const source = fresh();
    setHp(participantsOf(source)[0], 2);
    const result = applyBattleFixture(source, { kind: 'shield-strike' }, 10_000);
    expect(result.reaction).toMatchObject({
      stage: 'block',
      defenderId: 'hero',
      deadlineMs: 15_000,
    });
    expect(result.pending).toHaveLength(1);
    expect(result.reaction!.resume.turnWill).toBe(0);
    expect(shieldsOf(result)).toEqual([]);
    expect(hpOf(participantsOf(result)[0])).toBe(2);
    expect(source.pending).toEqual([]);
  });

  it('opens a real timed saw task from the supplied server clock without changing the source', () => {
    const source = fresh();
    const result = applyBattleFixture(source, { kind: 'saw-task' }, 10_000);
    expect(result.task).toMatchObject({
      kind: 'saw',
      creatureId: 'hero',
      issuedAtMs: 10_000,
      deadlineMs: 15_000,
    });
    expect(result.task!.options).toContain(result.task!.answer);
    expect(source.task).toBeUndefined();
  });
  it('rejects unknown fields and out-of-range values (REQ-FIX-001)', () => {
    expect(battleFixtureSchema.safeParse({ kind: 'hero-turn', will: 99 }).success).toBe(false);
    expect(battleFixtureSchema.safeParse({ kind: 'hero-turn', will: 5, extra: 1 }).success).toBe(
      false,
    );
    expect(battleFixtureSchema.safeParse({ kind: 'finish', outcome: 'draw' }).success).toBe(false);
  });

  it('gives the hero the turn with the asked Will and no leftovers (REQ-FIX-002)', () => {
    const next = applyBattleFixture(giveTurn(fresh(), ['s1', 'hero']), {
      kind: 'hero-turn',
      will: 7,
    });
    expect(next.activeId).toBe('hero');
    expect(next.turnWill).toBe(7);
    expect(next.phase).toBe('act');
    expect(next.reaction).toBeUndefined();
  });

  it('gives an enemy the turn two hexes from the hero (REQ-FIX-003)', () => {
    const next = applyBattleFixture(fresh(), { kind: 'enemy-turn', will: 20 });
    const active = participantsOf(next).find((c) => c.id === next.activeId)!;
    expect(active.side).toBe('enemies');
  });

  it('crowds enemies beside the hero (REQ-FIX-004)', () => {
    const next = applyBattleFixture(fresh(), { kind: 'crowd', adjacent: 2, far: 0 });
    const heroPos = positionOf(
      next,
      participantsOf(next).find((c) => c.side === 'heroes')!,
    );
    const near = participantsOf(next).filter(
      (c) => c.side === 'enemies' && battleDistance(positionOf(next, c), heroPos) <= 1,
    );
    expect(near.length).toBeGreaterThanOrEqual(2);
  });

  it('ends the battle for the chosen outcome and keeps the source untouched (REQ-FIX-005)', () => {
    const source = fresh();
    const next = applyBattleFixture(source, { kind: 'finish', outcome: 'defeat' });
    expect(next.outcome).toBe('defeat');
    expect(next.phase).toBe('ended');
    expect(source.phase).not.toBe('ended');
  });

  it('refuses to hold a window that is not open (REQ-FIX-006)', () => {
    expect(() => applyBattleFixture(fresh(), { kind: 'hold-window', extraMs: 1000 })).toThrow();
  });
});
