import { expect, it } from 'vitest';
import { serializeWorldDocument } from './static-board-document';
import { openBoard } from './open-board';
import { createServerWorld } from './hero-presence-test-setup';
import { testGame } from './game-boards-test-setup';

const heroId = 'format-hero';
const sight = { equip: {} };

function storedDocument(location: 'camping' | 'cave'): Record<string, unknown> {
  const world = createServerWorld(location, 'format-map', 'format-seed', heroId, sight, testGame());
  return JSON.parse(JSON.stringify(serializeWorldDocument(world))) as Record<string, unknown>;
}

const open = (document: unknown) =>
  openBoard({ kind: 'STORED', document, now: 0 }, { heroId, sight, game: testGame() });

it.each([
  ['camping', 'static-board-cells'],
  ['cave', 'board-cells'],
] as const)('REQ-SAVE-29 %s saves a board without tokens as %s', (location, format) => {
  const stored = storedDocument(location);
  expect(stored).toMatchObject({ format });
  expect(stored.board).not.toHaveProperty('tokens');
});

it.each([
  ['camping', 'static-board-field', { tokens: [], removed: {} }],
  ['cave', 'board-field', { tokens: [] }],
] as const)(
  'REQ-SAVE-29 a %s document saved with board tokens as %s is an unsupported format',
  (location, format, tokenFields) => {
    const stored = storedDocument(location);
    const old = { ...stored, format, board: { ...(stored.board as object), ...tokenFields } };
    expect(() => open(old)).toThrow(expect.objectContaining({ code: 'SAVE_FORMAT_UNSUPPORTED' }));
  },
);

it.each(['camping', 'cave'] as const)(
  'REQ-SAVE-29 a current %s document with board tokens is a damaged document',
  (location) => {
    const stored = storedDocument(location);
    const damaged = { ...stored, board: { ...(stored.board as object), tokens: [] } };
    expect(() => open(damaged)).toThrow(expect.objectContaining({ code: 'SAVE_DOCUMENT_INVALID' }));
  },
);
