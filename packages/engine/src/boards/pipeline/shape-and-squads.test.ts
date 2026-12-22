import { describe, expect, it } from 'vitest';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import { getHexNeighbors, hexDistance, coordinateKey } from '../../utils/hex-utils';
import { isSquadKey } from '../../content/squad-keys';
import { CAVE_MODEL } from '../../content/boards/models/cave';
import { CAVE_BOSS_MODEL } from '../../content/boards/models/cave-boss';
import { parseCoordinateKey } from '../board-cell-map';
import { boundsVoid } from './pieces/bounds';
import { checkShape } from './pieces/checks';
import { objectsSquads } from './pieces/squads';
import { findEntryCoord, floorStepsFrom, openNeighbourCount } from './pieces/rules';
import { cellKeys, draftFrom, pieceContext } from './piece-test-setup';
import { runBoardPipeline } from './run-board-pipeline';
import type { BoardDraft } from './types';
import { testGame } from '../../world/game-boards-test-setup';
import { tokenOn } from '../../world/token-commands';

const SEEDS = 200;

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

  function twoRooms(rows = TWO_ROOMS): BoardDraft {
    const draft = draftFrom(rows);
    draft.regions.push(room('a', [1, 2]), room('b', [4, 5]));
    draft.links.push({ from: 'a', to: 'b' });
    return draft;
  }

  const judge = (draft: BoardDraft, params = PARAMS) =>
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

describe('OBJECTS:squads', () => {
  const ROOM = [
    '# # # # # # # # #',
    'X . . . . . . . #',
    '# . . . . . . . #',
    '# . . . . . T . #',
    '# . . . . . . . #',
    '# # # # # # # # #',
  ];
  type Placement = Parameters<typeof objectsSquads.run>[1]['place'][number];

  function placed(seed: string, place: Placement[], spacing = 3) {
    const draft = draftFrom(ROOM);
    const steps = floorStepsFrom(draft, findEntryCoord(draft)!);
    objectsSquads.run(draft, { kind: 'squads', spacing, place }, pieceContext(seed));
    const squads = cellKeys(
      draft,
      (cell) => !!cell.hexobject && isSquadKey(cell.hexobject.hexobjectKey),
    );
    return { draft, steps, squads };
  }

  it('OBJECTS:squads puts the treasure squad beside the chest and leaves the chest three open sides', () => {
    for (let i = 0; i < SEEDS; i += 1) {
      const { draft, squads, steps } = placed(`treasure-${i}`, [
        { squad: 'skeleton-pack', spot: 'treasure', minSteps: 3 },
      ]);
      expect(squads).toHaveLength(1);
      const chest = { columnIndex: 6, rowIndex: 3 };
      expect(getHexNeighbors(chest).map(coordinateKey)).toContain(squads[0]);
      expect(openNeighbourCount(draft, chest)).toBeGreaterThanOrEqual(3);
      expect(steps.get(squads[0])).toBeGreaterThanOrEqual(3);
    }
  });

  it('OBJECTS:squads puts the deep squad on the farthest free floor and keeps squads apart', () => {
    for (let i = 0; i < SEEDS; i += 1) {
      const { squads, steps } = placed(`deep-${i}`, [
        { squad: 'bone-court', spot: 'deep', minSteps: 3 },
        { squad: 'lone-skeleton', spot: 'deep', minSteps: 1 },
      ]);
      expect(squads).toHaveLength(2);
      const [first, second] = squads.map(parseCoordinateKey);
      expect(hexDistance(first, second)).toBeGreaterThan(3);
      const farthest = Math.max(...steps.values());
      expect(squads.map((key) => steps.get(key))).toContain(farthest);
    }
  });

  it('OBJECTS:squads reports a required shortfall when no floor is far enough', () => {
    const { draft, squads } = placed('none', [
      { squad: 'lone-skeleton', spot: 'deep', minSteps: 40 },
    ]);
    expect(squads).toEqual([]);
    expect(draft.trace.shortfalls).toMatchObject([
      { ruleId: 'squad:lone-skeleton', wanted: 1, placed: 0, required: true },
    ]);
  });

  it.skip.each([
    [CAVE_MODEL, 2],
    [CAVE_BOSS_MODEL, 3],
  ] as const)(
    'OBJECTS:squads keeps the cave squads apart and at their minimum distance from the entrance (%#) @needs-tokens:squads',
    (model, count) => {
      for (let i = 0; i < SEEDS; i += 1) {
        const seed = `cave-squads-${i}`;
        const { map, measures } = runBoardPipeline(model, {
          boardId: model.id,
          seed,
          game: testGame(),
        });
        const squads = map.cells.filter((tile) => {
          const hexobject = tokenOn(map, tile);
          return hexobject && isSquadKey(hexobject.hexobjectKey);
        });
        expect(squads, seed).toHaveLength(count);
        for (const a of squads) {
          for (const b of squads) {
            if (a !== b) expect(hexDistance(a.coordinates, b.coordinates), seed).toBeGreaterThan(3);
          }
        }
        if (count === 3)
          expect(measures!.stepsToObject['bone-court'], seed).toBeGreaterThanOrEqual(4);
      }
    },
  );

  it('OBJECTS:squads takes the squad from a board parameter and never leaves the bound room', () => {
    const draft = draftFrom(ROOM);
    const cells = [
      { columnIndex: 2, rowIndex: 3 },
      { columnIndex: 3, rowIndex: 3 },
    ];
    draft.regions.push({ id: 'cellar', role: 'cellar', cells });
    const place = {
      squad: { param: 'boss', default: HEXOBJECT_KEYS.BONE_COURT },
      spot: 'deep' as const,
      region: 'cellar',
      minSteps: 1,
    };
    const run = (params: Record<string, unknown>) =>
      objectsSquads.run(
        draft,
        { kind: 'squads', spacing: 1, place: [place] },
        { ...pieceContext('param'), params },
      );
    expect(() => run({ boss: 'chest' })).toThrow('names no squad');
    run({ boss: 'lone-skeleton' });
    const isSquad = (cell: { hexobject?: { hexobjectKey: string } }) =>
      cell.hexobject?.hexobjectKey === 'lone-skeleton';
    const [spot] = cellKeys(draft, isSquad);
    expect(cells.map(coordinateKey)).toContain(spot);
  });
});
