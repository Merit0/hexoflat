import { beforeEach, expect, it } from 'vitest';
import { fakeBoardSnapshot, seedFakeSession } from '@/test-support/fake-session';
import { snapshot } from '@/test-support/fake-player-server';
import {
  InvalidWorldResponseError,
  refusedWorldCommand,
  worldResultOf,
} from '@/services/inventory/world-command-result';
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
  const response = {
    ...refusedWorldCommand('UNUSED'),
    ok: true,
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

  expect(applyWalk(board, response).heroCoordinates).toEqual(last);
});

it('REQ-MOVE-11 applies the revelations from every step', () => {
  const { board, response } = exampleWalk();

  expect(applyWalk(board, response).cells).toEqual(
    response.walk.steps.flatMap((step) => step.revealed),
  );
  expect(board.cells.map((cell) => cell.kind)).toEqual(['hidden', 'hidden']);
});

it('REQ-BOARD-013 replaces the entire board with the travel snapshot', () => {
  const { board, response } = exampleWalk();
  const destination = fakeBoardSnapshot('silesia-north');

  expect(
    applyWalk(board, {
      ...response,
      travel: { locationKey: destination.locationKey, world: destination },
    }),
  ).toEqual(destination);
});

it.each([
  { name: 'walk', walk: { steps: [], stopReason: 'UNKNOWN' } },
  {
    name: 'travel',
    walk: { steps: [], stopReason: 'MAP_CONNECTOR' },
    travel: { locationKey: 'silesia-north', world: { boardId: 'incomplete' } },
  },
])('REQ-MOVE-11 rejects malformed $name at the response boundary', ({ walk, travel }) => {
  const response = {
    commandId: 'walk',
    result: 'applied' as const,
    aggregates: snapshot().aggregates,
    effects: [],
    events: [],
    revealed: [],
    hero: null,
    walk,
    travel,
  };

  expect(() => worldResultOf(response)).toThrow(InvalidWorldResponseError);
});
