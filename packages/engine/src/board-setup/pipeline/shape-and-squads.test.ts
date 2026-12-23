import { describe, expect, it } from 'vitest';
import { BoardCellMap, GROUND_CELL } from '../../board-creator/board-cell-map';
import type { BoardPlan } from '../../board-creator/board-plan';
import { BoardTrace } from '../../board-creator/board-trace';
import { boundsVoid } from '../../board-creator/pieces/bounds';
import { checkShape } from '../../board-creator/pieces/shape';
import { coordinateKey } from '../../utils/hex-utils';
import { deriveStream } from '../../utils/random-seeded';

function draftFrom(rows: string[]): BoardPlan {
  const cellMap = new BoardCellMap();
  const border = new Set<string>();
  rows.forEach((row, rowIndex) => {
    row.split(' ').forEach((symbol, columnIndex) => {
      if (symbol === '~') return;
      const at = { columnIndex, rowIndex };
      cellMap.set(at, GROUND_CELL);
      if (symbol === '#') border.add(coordinateKey(at));
    });
  });
  return {
    frame: { columns: 13, rows: 11 },
    cellMap,
    border,
    regions: [],
    links: [],
    trace: new BoardTrace(),
  };
}

const pieceContext = (seed: string) => ({ seed, rng: deriveStream(seed, 'piece-test') });

describe('BOUNDS:void', () => {
  it('BOUNDS:void adds, removes and changes nothing', () => {
    const draft = draftFrom(['~ . # .', '. ~ ~ #', '# # . .']);
    const before = [...draft.cellMap.entries()];
    boundsVoid.run(draft, { kind: 'void' }, pieceContext('void'));
    expect([...draft.cellMap.entries()]).toEqual(before);
    expect(draft.regions).toEqual([]);
  });
});

describe('CHECKS:shape', () => {
  const TWO_ROOMS = ['~ ~ ~ ~ ~ ~ ~', '~ . . # . . ~', '~ . . . . . ~', '~ ~ ~ ~ ~ ~ ~'];
  const PARAMS = { kind: 'shape' as const, minRegions: 2, minRegionHexes: 4 };

  function room(id: string, columns: number[]) {
    const cells = [1, 2].flatMap((rowIndex) =>
      columns.map((columnIndex) => ({ columnIndex, rowIndex })),
    );
    return { id, role: 'room', cells };
  }

  function twoRooms(rows = TWO_ROOMS): BoardPlan {
    const draft = draftFrom(rows);
    draft.regions.push(room('a', [1, 2]), room('b', [4, 5]));
    draft.links.push({ from: 'a', to: 'b' });
    return draft;
  }

  const judge = (draft: BoardPlan, params = PARAMS) =>
    checkShape.run(draft, params, pieceContext('shape'));

  it('CHECKS:shape accepts two linked rooms on one connected floor', () => {
    expect(judge(twoRooms())).toEqual({ ok: true });
  });

  it('CHECKS:shape refuses too few rooms', () => {
    expect(judge(twoRooms(), { ...PARAMS, minRegions: 3 })).toEqual({
      ok: false,
      code: 'TOO_FEW_REGIONS',
      reason: 'only 2 of 3 regions',
    });
  });

  it('CHECKS:shape refuses a room below the minimum, walls not counted as floor', () => {
    const walled = TWO_ROOMS.map((row, index) => (index === 1 ? '~ # . # . . ~' : row));
    expect(judge(twoRooms(walled))).toEqual({
      ok: false,
      code: 'REGION_TOO_SMALL',
      reason: 'region "a" is smaller than 4',
    });
  });

  it('CHECKS:shape refuses a floor in two pieces', () => {
    const cut = TWO_ROOMS.map((row, index) => (index === 2 ? '~ . . # . . ~' : row));
    expect(judge(twoRooms(cut))).toEqual({
      ok: false,
      code: 'DISCONNECTED_FLOOR',
      reason: 'floor is not one connected area',
    });
  });

  it('CHECKS:shape refuses floor in a frame corner', () => {
    const draft = twoRooms(['. . ~ ~ ~ ~ ~', ...TWO_ROOMS.slice(1)]);
    expect(judge(draft)).toEqual({
      ok: false,
      code: 'OCCUPIED_CORNER',
      reason: 'a frame corner is floor',
    });
  });

  it('CHECKS:shape refuses unlinked rooms that touch', () => {
    const draft = draftFrom(['~ ~ ~ ~ ~ ~', '~ . . . . ~', '~ . . . . ~']);
    draft.regions.push(room('a', [1, 2]), room('b', [3, 4]));
    expect(judge(draft)).toEqual({
      ok: false,
      code: 'UNLINKED_REGIONS_TOUCH',
      reason: 'unlinked regions "a" and "b" touch',
    });
    draft.links.push({ from: 'b', to: 'a' });
    expect(judge(draft)).toEqual({ ok: true });
  });
});
