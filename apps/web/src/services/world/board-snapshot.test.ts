import { describe, expect, it } from 'vitest';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import { worldResultOf } from '@/services/inventory/world-command-result';
import {
  applyHeldUpdate,
  pathOf,
  reachTreeOf,
  updateBoardSnapshot,
  type BoardSnapshot,
} from './board-snapshot';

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

describe('REQ-CAVE-006 a step adds the revealed tokens to the board', () => {
  const heroToken = { id: 'hero-1', kind: 'hero', coordinates: hero, options: [] };
  const entrance = {
    id: 'reach-map:6:2',
    kind: 'cave-entrance',
    coordinates: second,
    options: [{ toolId: 'hero-1:hand:weapon', action: EHexActionType.ENTER as const }],
  };
  const board = {
    boardId: 'reach-map',
    locationKey: 'silesia',
    cells: [{ kind: 'hidden', coordinates: second }],
    tokens: [heroToken],
    engagement: null,
    reach: reachTreeOf(reach, hero),
  } as unknown as BoardSnapshot;
  const step = (revealedTokens: unknown) =>
    worldResultOf({
      ...response,
      hero: { ...response.hero, coordinates: first },
      reach: [],
      revealedTokens,
    }) as Parameters<typeof updateBoardSnapshot>[1];

  it('REQ-CAVE-006 the entrance and its options are on the board at once', () => {
    const { tokens } = updateBoardSnapshot(board, step([entrance]));

    expect(tokens).toEqual([entrance, { ...heroToken, coordinates: first }]);
  });

  it('REQ-CAVE-006 a token that is already on the board is not doubled', () => {
    const known = updateBoardSnapshot(board, step([entrance]));

    const { tokens } = updateBoardSnapshot(known, step([{ ...entrance, options: [] }]));

    expect(tokens.filter(({ id }) => id === entrance.id)).toEqual([{ ...entrance, options: [] }]);
  });

  it('REQ-CAVE-006 an answer without tokens keeps the tokens of the board', () => {
    const known = updateBoardSnapshot(board, step([entrance]));

    expect(updateBoardSnapshot(known, step(undefined)).tokens).toContainEqual(entrance);
  });

  it('REQ-CAVE-006 a step with KNOWLEDGE adds the entrance', () => {
    const { tokens } = applyHeldUpdate(board, {
      place: { locationKey: 'silesia', mapId: 'reach-map' },
      heroCell: first,
      revealed: [],
      revealedTokens: [entrance],
      reach: [],
    });

    expect(tokens).toContainEqual(entrance);
  });

  it('REQ-CAVE-006 a token without options is refused at the edge', () => {
    const { options, ...bare } = entrance;

    expect(options).toHaveLength(1);
    expect(() => step([bare])).toThrow(expect.objectContaining({ code: 'INVALID_WORLD_RESPONSE' }));
  });
});
