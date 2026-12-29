import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Interaction } from '@hexoflat/engine/token-interaction/interaction-options';
import type { AppliedWorldCommandResult } from '@/services/inventory/world-command-result';
import { heroTokenAt } from '@/test-support/board-fixtures';
import type * as BoardSnapshots from './board-snapshot';
import type { BoardSnapshot } from './board-snapshot';
import {
  animatePortalArrival,
  animatePortalEntry,
  registerPortalAnimation,
} from './portal-animation';

vi.mock('./board-snapshot', async (importOriginal) => ({
  ...(await importOriginal<typeof BoardSnapshots>()),
  parseBoardSnapshot: (world: BoardSnapshot) => world,
}));

const GATE = { columnIndex: 7, rowIndex: 14 };
const BESIDE = { columnIndex: 7, rowIndex: 15 };
const FAR = { columnIndex: 1, rowIndex: 1 };
const play = vi.fn(async () => {});
let unregister: () => void;

function boardWith(kind: string, hero = BESIDE): BoardSnapshot {
  const gate = { id: 'gate', kind, coordinates: GATE, options: [] };
  return { boardId: kind, tokens: [heroTokenAt(hero), gate] } as unknown as BoardSnapshot;
}

function crossing(world: BoardSnapshot, extra: object = {}): AppliedWorldCommandResult {
  return {
    ok: true,
    events: [],
    travel: { world },
    ...extra,
  } as unknown as AppliedWorldCommandResult;
}

const ENTER = { toolId: 'hand', targetId: 'gate', action: 'ENTER' } as Interaction;

beforeEach(() => {
  play.mockClear();
  unregister = registerPortalAnimation(play);
});
afterEach(() => unregister());

describe('REQ-HEAVEN-006 the hero goes through the vortex of the heaven portal', () => {
  it('REQ-HEAVEN-006 the vortex takes the hero in and lets them out of the gate back', async () => {
    const north = boardWith('heaven-portal');
    const aurora = boardWith('heaven-portal');

    await animatePortalEntry(north, ENTER, crossing(aurora));
    await animatePortalArrival(north, ENTER, crossing(aurora));

    expect(play.mock.calls).toEqual([
      [north, 'gate'],
      [aurora, GATE],
    ]);
  });

  it('REQ-HEAVEN-006 a hero portal lets the hero out where its event says', async () => {
    const left = boardWith('hero-portal-endpoint');
    const home = boardWith('tree');
    const events = [{ type: 'HERO_PORTAL_CROSSED', payload: FAR }];

    await animatePortalArrival(left, ENTER, crossing(home, { events }));

    expect(play.mock.calls).toEqual([[home, FAR]]);
  });

  it('REQ-TS-029 a vortex on the back of a token takes the hero in', async () => {
    const north = boardWith('tree');
    const gate = { ...north.tokens[1], face: 'BACK', activeKind: 'heaven-portal' };
    const turned = { ...north, tokens: [north.tokens[0], gate] } as BoardSnapshot;

    await animatePortalEntry(turned, ENTER, crossing(north));

    expect(play.mock.calls).toEqual([[turned, 'gate']]);
  });

  it.each([
    ['a gate without a vortex', 'homeland-gate', {}],
    ['a replayed answer', 'heaven-portal', { replayed: true }],
    ['a refused crossing', 'heaven-portal', { travel: undefined }],
  ])('REQ-HEAVEN-006 %s plays nothing', async (_name, kind, extra) => {
    const board = boardWith(kind);

    await animatePortalEntry(board, ENTER, crossing(board, extra));
    await animatePortalArrival(board, ENTER, crossing(board, extra));

    expect(play).not.toHaveBeenCalled();
  });

  it('REQ-HEAVEN-006 a gate that is not beside the hero is not the way out', async () => {
    const north = boardWith('heaven-portal');

    await animatePortalArrival(north, ENTER, crossing(boardWith('heaven-portal', FAR)));

    expect(play).not.toHaveBeenCalled();
  });
});
