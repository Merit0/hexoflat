import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '@hexoflat/engine/commands/types';
import { planBattleAnimation, type AnimatedCreature } from './battle-animation-plan';
import { BATTLE_TIMING } from './battle-timing';
import { offsetToAxial } from '@hexoflat/engine/utils/hex-utils';

const hero: AnimatedCreature = { id: 'hero', side: 'heroes', pos: { columnIndex: 9, rowIndex: 8 } };
const ev = (type: string, payload: Record<string, unknown>): DomainEvent => ({ type, payload });

describe('planBattleAnimation', () => {
  it('walks an enemy hex by hex like the hero, then swings the tool from where it stands for one second', () => {
    const skeleton: AnimatedCreature = {
      id: 's1',
      side: 'enemies',
      pos: { columnIndex: 10, rowIndex: 8 },
    };
    const steps = planBattleAnimation(
      [
        ev('TURN_STARTED', { creatureId: 's1', will: 20 }),
        ev('CREATURE_MOVED', {
          creatureId: 's1',
          from: { columnIndex: 12, rowIndex: 8 },
          to: { columnIndex: 11, rowIndex: 8 },
        }),
        ev('CREATURE_MOVED', {
          creatureId: 's1',
          from: { columnIndex: 11, rowIndex: 8 },
          to: { columnIndex: 10, rowIndex: 8 },
        }),
        ev('STRIKE_LANDED', {
          attackerId: 's1',
          targetId: 'hero',
          fromHex: null,
          ring: [{ columnIndex: 10, rowIndex: 8 }],
        }),
        ev('TURN_ENDED', { creatureId: 's1' }),
      ],
      [hero, skeleton],
    );

    expect(steps.map((s) => s.kind)).toEqual(['walk', 'walk', 'strike']);
    expect(steps[0]).toMatchObject({
      creatureId: 's1',
      from: { columnIndex: 12, rowIndex: 8 },
      to: { columnIndex: 11, rowIndex: 8 },
      durationMs: BATTLE_TIMING.stepMs,
    });
    expect(steps[2]).toMatchObject({
      targetId: 'hero',
      target: { columnIndex: 9, rowIndex: 8 },
      from: { columnIndex: 10, rowIndex: 8 },
      durationMs: BATTLE_TIMING.strikeMs,
    });
    expect(BATTLE_TIMING.strikeMs).toBe(1000);
  });

  it('walks the hero hex by hex like the map step', () => {
    const steps = planBattleAnimation(
      [
        ev('CREATURE_MOVED', {
          creatureId: 'hero',
          from: { columnIndex: 9, rowIndex: 8 },
          to: { columnIndex: 10, rowIndex: 8 },
        }),
        ev('CREATURE_MOVED', {
          creatureId: 'hero',
          from: { columnIndex: 10, rowIndex: 8 },
          to: { columnIndex: 11, rowIndex: 8 },
        }),
      ],
      [{ ...hero, pos: { columnIndex: 11, rowIndex: 8 } }],
    );
    expect(steps).toEqual([
      {
        kind: 'walk',
        creatureId: 'hero',
        from: { columnIndex: 9, rowIndex: 8 },
        to: { columnIndex: 10, rowIndex: 8 },
        durationMs: BATTLE_TIMING.stepMs,
      },
      {
        kind: 'walk',
        creatureId: 'hero',
        from: { columnIndex: 10, rowIndex: 8 },
        to: { columnIndex: 11, rowIndex: 8 },
        durationMs: BATTLE_TIMING.stepMs,
      },
    ]);
  });

  it('swings the tool the hero struck with from the hex the hero struck from', () => {
    const skeleton: AnimatedCreature = {
      id: 's1',
      side: 'enemies',
      pos: { columnIndex: 10, rowIndex: 8 },
    };
    const [strike] = planBattleAnimation(
      [
        ev('STRIKE_LANDED', {
          attackerId: 'hero',
          targetId: 's1',
          fromHex: { columnIndex: 9, rowIndex: 8 },
          itemKey: 'sword',
          ring: [{ columnIndex: 9, rowIndex: 8 }],
        }),
      ],
      [hero, skeleton],
    );
    expect(strike).toMatchObject({
      kind: 'strike',
      from: { columnIndex: 9, rowIndex: 8 },
      target: { columnIndex: 10, rowIndex: 8 },
      toolKey: 'sword',
      durationMs: BATTLE_TIMING.strikeMs,
    });
  });

  it('slides along an oil path, shakes on a ledge fall and on lost hearts', () => {
    const pushed: AnimatedCreature = { ...hero, pos: { columnIndex: 11, rowIndex: 8 } };
    const steps = planBattleAnimation(
      [
        ev('DISPLACED', {
          targetId: 'hero',
          mode: 'push',
          from: { columnIndex: 9, rowIndex: 8 },
          path: [
            { columnIndex: 10, rowIndex: 8 },
            { columnIndex: 11, rowIndex: 8 },
          ],
          slid: true,
          fell: true,
        }),
        ev('CREATURE_DAMAGED', { creatureId: 'hero', amount: 1, hp: 5 }),
      ],
      [pushed],
    );
    expect(steps.map((s) => s.kind)).toEqual(['slide', 'shake', 'shake']);
    expect(steps[0]).toMatchObject({
      path: [
        { columnIndex: 9, rowIndex: 8 },
        { columnIndex: 10, rowIndex: 8 },
        { columnIndex: 11, rowIndex: 8 },
      ],
      durationMs: BATTLE_TIMING.slidePerHexMs * 2,
    });
    expect(steps[1]).toMatchObject({ style: 'fall', at: { columnIndex: 11, rowIndex: 8 } });
    expect(steps[2]).toMatchObject({
      style: 'hit',
      damage: 1,
      durationMs: BATTLE_TIMING.woundMs,
    });
  });

  it('ejects a creature from the saw and ignores boulders', () => {
    const steps = planBattleAnimation(
      [
        ev('DISPLACED', {
          targetId: 'boulder-1',
          from: { columnIndex: 14, rowIndex: 8 },
          path: [{ columnIndex: 15, rowIndex: 8 }],
          slid: false,
          fell: false,
        }),
        ev('THROWN_CLEAR', {
          creatureId: 'hero',
          from: { columnIndex: 10, rowIndex: 8 },
          to: { columnIndex: 9, rowIndex: 8 },
        }),
      ],
      [hero],
    );
    expect(steps).toEqual([
      {
        kind: 'eject',
        creatureId: 'hero',
        from: { columnIndex: 10, rowIndex: 8 },
        to: { columnIndex: 9, rowIndex: 8 },
        durationMs: BATTLE_TIMING.sawEjectMs,
      },
    ]);
  });

  it('plans nothing for bookkeeping events', () => {
    expect(planBattleAnimation([ev('PHASE_CHANGED', { phase: 'act' })], [hero])).toEqual([]);
  });
});

describe('planBattleAnimation: looting a grave', () => {
  const grave = { columnIndex: 10, rowIndex: 8 };
  const entry = { columnIndex: 11, rowIndex: 8 };

  it('walks the hero from the entry hex onto the grave, and holds him on the entry hex until then', () => {
    const standing: AnimatedCreature = { id: 'hero', side: 'heroes', pos: grave };
    const steps = planBattleAnimation(
      [
        ev('CONTAINER_OPENED', {
          actorId: 'hero',
          hex: offsetToAxial(grave),
          from: offsetToAxial(entry),
          placed: [
            { hex: offsetToAxial({ columnIndex: 10, rowIndex: 9 }), itemKey: 'coins', amount: 5 },
          ],
          toBag: [],
        }),
      ],
      [standing],
    );
    expect(steps).toEqual([
      {
        kind: 'walk',
        creatureId: 'hero',
        from: entry,
        to: grave,
        durationMs: BATTLE_TIMING.stepMs,
      },
    ]);
  });

  it('plays nothing when the grave was empty and the hero stayed where he was', () => {
    const steps = planBattleAnimation(
      [
        ev('CONTAINER_OPENED', {
          actorId: 'hero',
          hex: offsetToAxial(grave),
          from: offsetToAxial(entry),
          nothing: true,
        }),
      ],
      [{ id: 'hero', side: 'heroes', pos: entry }],
    );
    expect(steps).toEqual([]);
  });
});
