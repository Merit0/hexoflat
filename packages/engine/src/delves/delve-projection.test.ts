import { describe, expect, it, vi } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { AGGREGATES } from '../aggregates/registry';
import type * as EntranceSpots from '../content/boards/delve-entrance-spots';
import { drawnDelveEntrances } from '../content/boards/delve-entrance-spots';
import { closeDelve, delveEntranceHex, delveEntranceId, openDelveLevels } from './delve-record';
import { projectDelves } from './delve-projection';
import { DESCEND, HERO, NORTH, SECRET, enter, mapOf, move } from './delve-test-setup';

vi.mock('../content/boards/delve-entrance-spots', async (importOriginal) => {
  const original = await importOriginal<typeof EntranceSpots>();
  return { ...original, drawnDelveEntrances: vi.fn(original.drawnDelveEntrances) };
});

const WEST = delveEntranceId('silesia-north', { columnIndex: 13, rowIndex: 11 });

describe('the public view of the delve entrances', () => {
  it('every drawn entrance is FREE with its recommended capacity before anything happens', () => {
    const first = { columnIndex: 1, rowIndex: 1 };
    const second = { columnIndex: 2, rowIndex: 2 };
    vi.mocked(drawnDelveEntrances).mockReturnValueOnce([
      { locationKey: 'silesia', hex: first, profileId: 'silesia-cave-north' },
      { locationKey: 'silesia-west', hex: second, profileId: 'silesia-cave-west' },
    ]);

    const projected = projectDelves(undefined, 1);

    expect(projected).toEqual({
      [delveEntranceId('silesia', first)]: { status: 'FREE', recommendedCapacity: 110 },
      [delveEntranceId('silesia-west', second)]: { status: 'FREE', recommendedCapacity: 130 },
    });
  });

  it('shows OPEN, then CLOSED with the day, then FREE again on that day', () => {
    const { delves } = enter(undefined);
    const { length: total } = delves.records[NORTH].levels;
    expect(projectDelves(delves, 1)[NORTH]).toEqual({
      status: 'OPEN',
      recommendedCapacity: 110,
      level: { number: 1, total },
    });
    const down = move(delves, DESCEND).delves;
    expect(projectDelves(down, 1, mapOf(down))).toMatchObject({
      [NORTH]: { inside: true, level: { number: 2, total } },
    });
    expect(projectDelves(down, 1, mapOf(down))[WEST]).not.toHaveProperty('inside');
    expect(projectDelves(down, 1, 'camp-1')[NORTH]).not.toHaveProperty('inside');
    const closed = closeDelve(delves, delves.records[NORTH], {
      heroId: HERO,
      dayId: 3,
      reason: 'DEATH',
    }).delves;
    expect(projectDelves(closed, 3)[NORTH]).toEqual({
      status: 'CLOSED',
      closedUntilDay: 4,
      recommendedCapacity: 110,
    });
    expect(projectDelves(closed, 4)[NORTH]).toEqual({ status: 'FREE', recommendedCapacity: 110 });
    expect(projectDelves(closed, 3)[WEST].status).toBe('FREE');
  });

  it('never carries a seed, a map id or a secret', () => {
    const { delves } = enter(undefined);
    const progress = { ...emptyProgressState(HERO), delves };
    const projected = JSON.stringify(
      AGGREGATES.progress.project(progress, { rngSeed: 'rng-secret' }, 1),
    );
    const { seed } = delves.records[NORTH];
    for (const secret of [seed, mapOf(delves), SECRET, 'rng-secret', 'opened', 'records'])
      expect(projected).not.toContain(secret);
    expect(projected).toContain('"recommendedCapacity":110');
  });
});

describe('the ids of an entrance and its levels', () => {
  it('reads the hex back from the id', () => {
    const hex = { columnIndex: 10, rowIndex: 3 };
    expect(delveEntranceHex(delveEntranceId('silesia', hex))).toEqual(hex);
    expect(delveEntranceHex(delveEntranceId('silesia-north', hex))).toEqual(hex);
  });

  it('lists the levels of OPEN delves only', () => {
    const first = enter(undefined).delves;
    const { delves } = enter(first, WEST);
    const closed = closeDelve(delves, delves.records[NORTH], {
      heroId: HERO,
      dayId: 1,
      reason: 'DEATH',
    }).delves;
    expect(openDelveLevels(undefined)).toEqual({});
    expect(openDelveLevels(closed)).toEqual({ [WEST]: [delves.records[WEST].levels[0].mapId] });
  });
});
