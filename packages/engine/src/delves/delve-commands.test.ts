import { describe, expect, it } from 'vitest';
import { CAVE_MODEL } from '../content/boards/models/cave';
import { CONTENT_VERSION } from '../content/content-version';
import { delveProfileOf } from '../content/delves';
import { DELVE_COMMAND_SCHEMAS, executeDelveCommand } from './delve-commands';
import {
  DELVE_CLOSE_REASONS,
  closeDelve,
  delveStatus,
  leaveDelve,
  openDelveAt,
} from './delve-record';
import {
  HERO,
  LEAVE,
  NORTH,
  PROFILE,
  WEST,
  accepted,
  context,
  enter,
  enterAt,
  types,
} from './delve-test-setup';

describe('REQ-DELVE-004 transitions of one entrance', () => {
  it('REQ-DELVE-004 entering a FREE entrance opens a delve with one cave level', () => {
    const out = enter(undefined);
    const record = out.delves.records[NORTH];
    expect(record).toMatchObject({
      entranceId: NORTH,
      profileId: PROFILE.id,
      profileVersion: PROFILE.version,
      contentVersion: CONTENT_VERSION,
      status: 'OPEN',
      currentLevel: 0,
      bossDefeated: false,
      levels: [{ index: 0, kind: 'cave', recipeVersion: CAVE_MODEL.version }],
    });
    expect(out.entered).toEqual({ record, fresh: true });
    expect(out.delves.opened).toEqual({ [NORTH]: 1 });
    expect(out.events).toEqual([
      {
        type: 'DELVE_OPENED',
        payload: {
          heroId: HERO,
          entranceId: NORTH,
          profileId: PROFILE.id,
          mapIds: [record.levels[0].mapId],
        },
      },
    ]);
  });

  it('REQ-DELVE-004 entering an OPEN entrance keeps the record and emits nothing', () => {
    const first = enter(undefined);
    const again = enter(first.delves);
    expect(again.delves).toEqual(first.delves);
    expect(again.events).toEqual([]);
    expect(again.entered).toEqual({ record: first.delves.records[NORTH], fresh: false });
  });

  it('REQ-DELVE-004 entering a CLOSED entrance is refused with the day number', () => {
    const { delves } = enter(undefined);
    const closed = closeDelve(delves, delves.records[NORTH], {
      heroId: HERO,
      dayId: 4,
      reason: 'DEATH',
    }).delves;
    expect(executeDelveCommand(closed, enterAt(NORTH), context({ dayId: 4 }))).toEqual({
      ok: false,
      code: 'DELVE_CLOSED',
      events: [
        {
          type: 'DELVE_REJECTED',
          payload: {
            heroId: HERO,
            reason: 'DELVE_CLOSED',
            entranceId: NORTH,
            closedUntilDay: 5,
          },
        },
      ],
    });
  });

  it('REQ-DELVE-004 leaving through the entrance removes the record without a cooldown', () => {
    const { delves } = enter(undefined);
    const [{ mapId }] = delves.records[NORTH].levels;
    const left = accepted(executeDelveCommand(delves, LEAVE, context({ mapId, profile: null })));
    expect(left.delves).toEqual({ opened: { [NORTH]: 1 }, records: {} });
    expect(left.events).toEqual([
      {
        type: 'DELVE_FREED',
        payload: { heroId: HERO, reason: 'LEFT', entranceId: NORTH, mapIds: [mapId] },
      },
    ]);
  });

  it.each(DELVE_CLOSE_REASONS)(
    'REQ-DELVE-004 %s closes the delve, drops every level and starts the cooldown',
    (reason) => {
      const { delves } = enter(undefined);
      const record = delves.records[NORTH];
      const closed = closeDelve(delves, record, { heroId: HERO, dayId: 3, reason });
      expect(closed.delves.records[NORTH]).toEqual({
        ...record,
        status: 'CLOSED',
        closedUntilDay: 3 + PROFILE.cooldownDays,
        levels: [],
      });
      expect(closed.events).toEqual([
        {
          type: 'DELVE_CLOSED',
          payload: {
            heroId: HERO,
            entranceId: NORTH,
            reason,
            closedUntilDay: 3 + PROFILE.cooldownDays,
            mapIds: [record.levels[0].mapId],
          },
        },
      ]);
    },
  );

  it('REQ-DELVE-004 leaving after the boss fell closes the delve with the reason BOSS', () => {
    const { delves } = enter(undefined);
    const beaten = { ...delves.records[NORTH], bossDefeated: true };
    const left = leaveDelve(delves, beaten, { heroId: HERO, dayId: 2 });
    expect(left.events[0]).toMatchObject({ type: 'DELVE_CLOSED', payload: { reason: 'BOSS' } });
    expect(left.delves.records[NORTH]).toMatchObject({ status: 'CLOSED', closedUntilDay: 3 });
  });
});

describe('REQ-DELVE-004 refusals and lost levels', () => {
  it('REQ-DELVE-004 LEAVE_DELVE outside a delve is refused', () => {
    const { delves } = enter(undefined);
    for (const state of [undefined, delves])
      expect(executeDelveCommand(state, LEAVE, context())).toMatchObject({
        ok: false,
        code: 'NOT_IN_DELVE',
      });
  });

  it('REQ-DELVE-004 LEAVE_DELVE works only on the first level', () => {
    const { delves } = enter(undefined);
    const record = delves.records[NORTH];
    const deep = { ...record.levels[0], index: 1, mapId: 'second-level' };
    const two = { ...record, levels: [...record.levels, deep], currentLevel: 1 };
    const state = { ...delves, records: { [NORTH]: two } };
    expect(executeDelveCommand(state, LEAVE, context({ mapId: 'second-level' }))).toMatchObject({
      ok: false,
      code: 'NOT_AT_ENTRANCE',
    });
  });

  it('an OPEN delve whose level document is gone starts a new delve with a new seed', () => {
    const first = enter(undefined);
    const again = enter(first.delves, NORTH, { holdsLevel: () => false });
    expect(types(again)).toEqual(['DELVE_FREED', 'DELVE_OPENED']);
    expect(again.delves.opened[NORTH]).toBe(2);
    expect(again.delves.records[NORTH].seed).not.toBe(first.delves.records[NORTH].seed);
  });

  it('refuses an entrance without a profile and an unknown payload field', () => {
    const out = executeDelveCommand(undefined, enterAt(NORTH), context({ profile: null }));
    expect(out).toMatchObject({ ok: false, code: 'NOT_A_DELVE' });
    const forged = { ...enterAt(NORTH), payload: { heroId: HERO, entranceId: NORTH, seed: 'x' } };
    expect(DELVE_COMMAND_SCHEMAS.ENTER_DELVE.safeParse(forged).success).toBe(false);
    expect(() => executeDelveCommand(undefined, forged, context())).toThrow();
  });

  it('never changes the given state', () => {
    const { delves } = enter(undefined);
    const before = structuredClone(delves);
    enter(delves, WEST);
    closeDelve(delves, delves.records[NORTH], { heroId: HERO, dayId: 1, reason: 'DEATH' });
    leaveDelve(delves, delves.records[NORTH], { heroId: HERO, dayId: 1 });
    expect(delves).toEqual(before);
  });
});

describe('REQ-DELVE-003 one record per entrance', () => {
  it('REQ-DELVE-003 two entrances hold two independent records', () => {
    const first = enter(undefined).delves;
    const both = enter(first, WEST, { profile: delveProfileOf('silesia-cave-west') }).delves;
    const [north, west] = [both.records[NORTH], both.records[WEST]];
    expect(north).toEqual(first.records[NORTH]);
    expect(west.profileId).toBe('silesia-cave-west');
    expect(west.seed).not.toBe(north.seed);
    expect(west.levels[0].mapId).not.toBe(north.levels[0].mapId);

    const closed = closeDelve(both, north, { heroId: HERO, dayId: 1, reason: 'DEATH' }).delves;
    expect(closed.records[WEST]).toEqual(west);
    expect(delveStatus(closed, NORTH, 1)).toBe('CLOSED');
    expect(delveStatus(closed, WEST, 1)).toBe('OPEN');
    expect(openDelveAt(closed, north.levels[0].mapId)).toBeUndefined();
  });

  it('REQ-DELVE-003 two entrances of one profile are still independent', () => {
    const both = enter(enter(undefined).delves, WEST).delves;
    expect(both.records[WEST].profileId).toBe(both.records[NORTH].profileId);
    expect(both.records[WEST].seed).not.toBe(both.records[NORTH].seed);
  });
});
