import { expect, it } from 'vitest';
import { savedBoardOf } from './saved-board-test-setup';
import { openBoard } from './open-board';
import { createServerWorld } from './hero-presence-test-setup';
import { testGame } from './game-boards-test-setup';

const heroId = 'format-hero';
const sight = { equip: {} };

function storedDocument(location: 'camping' | 'cave'): Record<string, unknown> {
  const world = createServerWorld(location, 'format-map', 'format-seed', heroId, sight, testGame());
  return savedBoardOf(world).document as Record<string, unknown>;
}

const open = (document: unknown) =>
  openBoard(
    { kind: 'STORED', document, stacks: [], explored: [], drawnChanges: [] },
    { heroId, sight, game: testGame() },
  );

it.each([
  ['camping', 'static-board-cells-v4'],
  ['cave', 'board-cells-v6'],
] as const)(
  'REQ-SAVE-29 %s saves a board without tokens or exploration as %s',
  (location, format) => {
    const stored = storedDocument(location);
    expect(stored).toMatchObject({ format });
    expect(JSON.stringify(stored)).not.toMatch(/tokens|revealed|explored/i);
  },
);

it.each([
  ['camping', 'static-board-cells-v3', { board: { revealed: ['1:1'] } }],
  ['cave', 'board-cells-v4', {}],
] as const)(
  'REQ-SAVE-29 a %s document saved with exploration as %s is an unsupported format',
  (location, format, explorationFields) => {
    const old = { ...storedDocument(location), ...explorationFields, format };
    expect(() => open(old)).toThrow(expect.objectContaining({ code: 'SAVE_FORMAT_UNSUPPORTED' }));
  },
);

it('REQ-BOARD-FMT-01 a generated board saved as board-cells-v5 is an unsupported format', () => {
  const { background, board, ...current } = storedDocument('cave');
  const removed = { name: '', width: 18, height: 17, complexity: 2, background, fogPolicy: 'FOG' };
  const old = {
    ...current,
    format: 'board-cells-v5',
    board: { ...removed, ...(board as object) },
  };

  expect(() => open(old)).toThrow(expect.objectContaining({ code: 'SAVE_FORMAT_UNSUPPORTED' }));
});

it.each([
  ['camping', { revealed: ['1:1'] }],
  ['cave', { heroCoordinates: { columnIndex: 1, rowIndex: 1 } }],
] as const)(
  'REQ-SAVE-29 a current %s document with an unknown field is a damaged document',
  (location, extra) => {
    const damaged = { ...storedDocument(location), ...extra };
    expect(() => open(damaged)).toThrow(expect.objectContaining({ code: 'SAVE_DOCUMENT_INVALID' }));
  },
);
