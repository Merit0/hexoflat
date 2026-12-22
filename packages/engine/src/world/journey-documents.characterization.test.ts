import { expect, it } from 'vitest';
import { savedBoardOf } from './saved-board-test-setup';
import { openBoard } from './open-board';
import { createServerWorld } from './hero-presence-test-setup';
import { testGame } from './game-boards-test-setup';

it.each([
  ['camping', 'static-board-cells-v4'],
  ['cave', 'board-cells-v6'],
] as const)('REQ-SAVE-01 %s keeps its %s document after re-saving', (location, format) => {
  const heroId = 'save-hero';
  const sight = { equip: {} };
  const world = createServerWorld(location, 'save-map', 'save-seed', heroId, sight, testGame());
  const stored = savedBoardOf(world);
  expect(stored.document).toMatchObject({ format });
  const loaded = openBoard({ kind: 'STORED', ...stored }, { heroId, sight, game: testGame() });
  expect(savedBoardOf(loaded)).toEqual(stored);
});
