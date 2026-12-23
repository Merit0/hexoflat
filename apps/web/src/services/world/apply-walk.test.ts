import { heroCellOn } from '@/services/world/board-snapshot';
import { beforeEach, expect, it } from 'vitest';
import { fakeBoardSnapshot, seedFakeSession } from '@/test-support/fake-session';
import { snapshot } from '@/test-support/fake-player-server';
import {
  InvalidWorldResponseError,
  worldResultOf,
  type WorldCommandResult,
} from '@/services/inventory/world-command-result';
import { InvalidBoardSnapshotError } from './board-snapshot';
import { installTravelledWorlds } from './served-world';
import { applyWalk } from './apply-walk';

beforeEach(() => {
  seedFakeSession('hero-walk');
});

function exampleWalk() {
  const snapshot = fakeBoardSnapshot('silesia');
  const first = { columnIndex: 1, rowIndex: 1 };
  const last = { columnIndex: 2, rowIndex: 1 };
  const template = snapshot.cells.find((cell) => cell.kind === 'revealed')!;
  const board = {
    ...snapshot,
    cells: [
      { kind: 'hidden' as const, coordinates: first },
      { kind: 'hidden' as const, coordinates: last },
    ],
  };
  const response: WorldCommandResult = {
    ok: true,
    reach: snapshot.reach,
    revealed: [],
    hero: null,
    events: [],
    effects: [],
    steps: [],
    serverNowMs: null,
    walk: {
      stopReason: 'TARGET_REACHED' as const,
      steps: [
        { coordinates: first, revealed: [{ ...template, coordinates: first }] },
        { coordinates: last, revealed: [{ ...template, coordinates: last }] },
      ],
    },
  };
  return { board, response, last };
}

it('REQ-MOVE-11 places the hero on the last confirmed step', () => {
  const { board, response, last } = exampleWalk();

  expect(heroCellOn(applyWalk(board, response))).toEqual(last);
});

it('REQ-MOVE-11 applies the revelations from every step', () => {
  const { board, response } = exampleWalk();

  expect(applyWalk(board, response).cells.map(({ kind }) => kind)).toEqual([
    'revealed',
    'revealed',
  ]);
});

it('REQ-MOVE-11 preserves the source board when revealing cells', () => {
  const { board, response } = exampleWalk();

  applyWalk(board, response);

  expect(board.cells.map(({ kind }) => kind)).toEqual(['hidden', 'hidden']);
});

it('REQ-MOVE-11 rejects a malformed walk at the response boundary', () => {
  const response = {
    commandId: 'walk',
    result: 'applied' as const,
    aggregates: snapshot().aggregates,
    effects: [],
    events: [],
    revealed: [],
    hero: null,
    walk: { steps: [], stopReason: 'UNKNOWN' },
  };

  expect(() => worldResultOf(response)).toThrow(InvalidWorldResponseError);
});

it.each(['walk', 'gate'])(
  'REQ-BOARD-013 rejects a malformed %s destination with the board error',
  (kind) => {
    const { response } = exampleWalk();
    const result = {
      ...response,
      walk: kind === 'walk' ? response.walk : undefined,
      travel: { locationKey: 'silesia-north', world: { boardId: 'incomplete' } },
    };

    expect(() => installTravelledWorlds(result)).toThrow(InvalidBoardSnapshotError);
  },
);
