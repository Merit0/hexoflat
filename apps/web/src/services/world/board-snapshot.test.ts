import type { BoardId } from '@hexoflat/engine/boards/board-id';
import { describe, expect, it } from 'vitest';
import { worldResultOf } from '@/services/inventory/world-command-result';
import { pathOf, reachTreeOf, updateBoardSnapshot, type BoardSnapshot } from './board-snapshot';

const hero = { columnIndex: 4, rowIndex: 2 };
const first = { columnIndex: 5, rowIndex: 2 };
const second = { columnIndex: 6, rowIndex: 2 };
const reach = [
  { at: first, via: hero, steps: 1, cost: 1 },
  { at: second, via: first, steps: 2, cost: 1 },
];
const response = {
  commandId: 'reach',
  result: 'applied' as const,
  hero: { locationKey: 'silesia', mapId: 'reach-map', coordinates: hero },
  aggregates: {},
  events: [],
  effects: [],
  revealed: [],
};

describe('server reach path', () => {
  it('REQ-MOVE-46 follows via from an adjacent target to the hero', () => {
    expect(pathOf(reachTreeOf(reach, hero), first)).toEqual([first, hero]);
  });

  it('REQ-MOVE-46 follows via from a distant target through its parent to the hero', () => {
    expect(pathOf(reachTreeOf(reach, hero), second)).toEqual([second, first, hero]);
  });

  it('REQ-MOVE-46 rejects an invalid parent at the edge', () => {
    expect(() => worldResultOf({ ...response, reach: [reach[1]] })).toThrow(
      expect.objectContaining({ code: 'INVALID_REACH_CHAIN', cause: 'Invalid reach parent' }),
    );
  });

  it('REQ-MOVE-46 rejects a root different from the hero at the edge', () => {
    expect(() => worldResultOf({ ...response, reach: [{ ...reach[0], via: second }] })).toThrow(
      expect.objectContaining({ code: 'INVALID_REACH_CHAIN', cause: 'Invalid reach origin' }),
    );
  });

  it('REQ-MOVE-46 validates a replay against the current hero position', () => {
    const replay = worldResultOf({
      ...response,
      replayed: true,
      reach,
      walk: { steps: [{ coordinates: first, revealed: [] }], stopReason: 'TARGET_REACHED' },
    });

    expect(replay.reach).toEqual(reachTreeOf(reach, hero));
  });

  it('REQ-MOVE-45 rejects a board update that omits reach', () => {
    const board = { reach: reachTreeOf(reach, hero) } as BoardSnapshot;
    const incomplete: unknown = { hero: null, revealed: [] };
    expect(() =>
      updateBoardSnapshot(board, incomplete as Parameters<typeof updateBoardSnapshot>[1]),
    ).toThrow(expect.objectContaining({ code: 'MISSING_REACH' }));
  });

  it('REQ-MOVE-46 distinguishes missing reach from an invalid chain', () => {
    expect(() => worldResultOf(response)).toThrow(
      expect.objectContaining({ code: 'MISSING_REACH' }),
    );
  });

  it('REQ-MOVE-46 rejects a loaded response without hero coordinates', () => {
    expect(() => worldResultOf({ ...response, hero: null, reach: [] })).toThrow(
      expect.objectContaining({ code: 'MISSING_HERO_POSITION' }),
    );
  });

  it('REQ-MOVE-46 validates the root against the hero in a loaded refusal', () => {
    const rejected = {
      ...response,
      result: 'rejected' as const,
      reach: [{ ...reach[0], via: second }],
    };
    expect(() => worldResultOf(rejected)).toThrow(
      expect.objectContaining({ code: 'INVALID_REACH_CHAIN' }),
    );
  });
});

describe('tool tokens of a command answer', () => {
  const tool = { id: 'hero-1:hand:weapon', kind: 'hand', slot: 'weapon' } as const;
  const under = { id: 'reach-map:5:2', kind: 'axe', coordinates: first };
  const board = {
    boardId: 'reach-map',
    locationKey: 'silesia',
    cells: [],
    tools: [tool],
    tokens: [under],
    reach: reachTreeOf(reach, hero),
  } as unknown as BoardSnapshot;
  type Events = NonNullable<Parameters<typeof updateBoardSnapshot>[1]['tokenEvents']>;
  const after = (held: BoardSnapshot, tokenEvents: Events) =>
    updateBoardSnapshot(held, { hero: null, revealed: [], reach: held.reach, tokenEvents });
  const at = { tokenId: tool.id, boardId: 'reach-map' as BoardId };
  const placed = { type: 'TOKEN_PLACED', payload: { ...at, at: first } } as const;

  it('REQ-TOOL-37 places, moves and removes the tool over the token of the cell', () => {
    const out = after(board, [placed]);
    expect(out.tokens).toEqual([under, { id: tool.id, kind: 'hand', coordinates: first }]);

    const turned = after(out, [
      { type: 'TOKEN_MOVED', payload: { ...at, from: first, to: second } },
    ]);
    expect(turned.tokens).toEqual([under, { id: tool.id, kind: 'hand', coordinates: second }]);

    const back = after(turned, [{ type: 'TOKEN_REMOVED', payload: { ...at, at: second } }]);
    expect(back.tokens).toEqual([under]);
  });

  it('REQ-TOOL-35 ignores a tool event of another board', () => {
    const other = { ...placed, payload: { ...placed.payload, boardId: 'old-map' as BoardId } };
    expect(after(board, [other]).tokens).toEqual([under]);
  });
});
