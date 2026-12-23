import { describe, expect, it } from 'vitest';
import { boundaryErrors } from '../boards/board-core-test-setup';
import { standsInRing, turnsInRing } from './ring';

const RING_FILE = 'ring/ring.ts';
const place = (columnIndex: number, rowIndex: number) => ({ columnIndex, rowIndex });
const CENTRE = place(100, 200);
const PLACES = [place(101, 200), place(100, 207), place(-3, 5)];

describe('REQ-RING-01 a ring knows only its places', () => {
  it('REQ-RING-01 a token stands on every place of the ring and nowhere else', () => {
    expect(PLACES.map((wanted) => standsInRing(PLACES, wanted))).toEqual([true, true, true]);
    expect(standsInRing(PLACES, CENTRE)).toBe(false);
    expect(standsInRing(PLACES, place(101, 201))).toBe(false);
    expect(standsInRing([], PLACES[0])).toBe(false);
  });

  it('REQ-RING-01 a token turns only to another place of the same ring', () => {
    expect(turnsInRing(PLACES, PLACES[0], PLACES[2])).toBe(true);
    expect(turnsInRing(PLACES, PLACES[0], { ...PLACES[0] })).toBe(false);
    expect(turnsInRing(PLACES, PLACES[0], CENTRE)).toBe(false);
  });
});

describe('REQ-RING-03 the ring module imports no other game code', () => {
  it.each([
    ['token', 'import-x/no-restricted-paths', "export * from '../world/token-registry';"],
    ['tool', 'import-x/no-restricted-paths', "export * from '../tools/hero-tools';"],
    ['board', 'import-x/no-restricted-paths', "export * from '../boards/board-queries';"],
    [
      'actor',
      'import-x/no-restricted-paths',
      "import type { Actor } from '../actors/actor-command';",
    ],
    ['package', 'no-restricted-imports', "export * from '@hexoflat/engine';"],
    ['dynamic', 'no-restricted-syntax', "export const load = () => import('../world/croupier');"],
  ])('REQ-RING-03 rejects a %s import', async (_kind, rule, code) => {
    expect(await boundaryErrors(RING_FILE, code)).toContain(rule);
  });

  it('REQ-RING-03 accepts its own module', async () => {
    expect(await boundaryErrors(RING_FILE, "export * from './ring';")).toEqual([]);
  });
});
