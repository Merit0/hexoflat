import { expect, it } from 'vitest';
import { serializeWorldDocument } from './static-board-document';
import { openBoard } from './open-board';
import { createServerWorld } from './hero-presence-test-setup';
import { testGame } from './game-boards-test-setup';

it.each([
  ['camping', 'static-board-cells-v3'],
  ['cave', 'board-cells-v4'],
] as const)('REQ-SAVE-01 %s keeps its %s document after re-saving', (location, format) => {
  const heroId = 'save-hero';
  const sight = { equip: {} };
  const world = createServerWorld(location, 'save-map', 'save-seed', heroId, sight, testGame());
  const stored = JSON.parse(JSON.stringify(serializeWorldDocument(world))) as unknown;
  expect(stored).toMatchObject({ format });
  const loaded = openBoard(
    { kind: 'STORED', document: stored },
    { heroId, sight, game: testGame() },
  );
  expect(JSON.parse(JSON.stringify(serializeWorldDocument(loaded)))).toEqual(stored);
});
