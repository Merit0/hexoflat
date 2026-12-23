import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CELL_TYPE_IDS } from '../../boards/cell-type';
import { TERRAIN } from '../../boards/terrain';
import { CELL_PIECES } from '../../board-creator/cell-pieces';

const ENGINE_SRC = join(import.meta.dirname, '..', '..');
const THIS_FILE = join('pipeline', 'registry.test.ts');
const TEST_TITLE =
  /\b(?:it|describe|test)(?:\.skip)?(?:\.each\([\s\S]*?\))?\(\s*(['"`])([\s\S]*?)\1/g;

function testTitles(): string[] {
  return readdirSync(ENGINE_SRC, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.test.ts') && !file.endsWith(THIS_FILE))
    .flatMap((file) =>
      [...readFileSync(join(ENGINE_SRC, file), 'utf8').matchAll(TEST_TITLE)].map(([, , t]) => t),
    );
}

function isNamedIn(titles: string[], tag: string): boolean {
  const exact = new RegExp(`(?<![\\w-])${tag}(?![\\w-])`);
  return titles.some((title) => exact.test(title));
}

const TITLES = testTitles();

describe('pipeline registries (REQ-BOARD-011)', () => {
  const pieces = Object.entries(CELL_PIECES).flatMap(([stage, registry]) =>
    Object.entries(registry).map(([key, piece]) => ({ ...piece, stage, key })),
  );

  it('registers at least one piece', () => {
    expect(pieces.length).toBeGreaterThan(0);
  });

  it.each(pieces)('$stage:$id has a Zod schema and a non-empty tableRule', (piece) => {
    expect(typeof piece.schema.safeParse).toBe('function');
    expect(piece.tableRule.trim().length).toBeGreaterThan(10);
  });

  it.each(pieces)('$stage:$id is registered under its own id', ({ id, key }) => {
    expect(id).toBe(key);
  });

  it.each(pieces)('REQ-BOARD-011 $stage:$id is named in the title of a test', ({ stage, id }) => {
    expect(isNamedIn(TITLES, `${stage.toUpperCase()}:${id}`)).toBe(true);
  });

  it.each(CELL_TYPE_IDS)('REQ-BOARD-011 TERRAIN entry %s has a tableRule and a test', (id) => {
    expect(TERRAIN[id].tableRule.trim().length).toBeGreaterThan(10);
    expect(TERRAIN[id].tableRule.trim().endsWith('.')).toBe(true);
    expect(isNamedIn(TITLES, `TERRAIN:${id}`)).toBe(true);
  });

  it('REQ-BOARD-011 a piece without a test is noticed', () => {
    expect(isNamedIn(['FORM:hexagonal field', 'OBJECTS:squads-old'], 'FORM:hexagon')).toBe(false);
    expect(isNamedIn(['OBJECTS:squads-old'], 'OBJECTS:squads')).toBe(false);
    expect(isNamedIn(['OBJECTS:squads keep apart'], 'OBJECTS:squads')).toBe(true);
  });
});
