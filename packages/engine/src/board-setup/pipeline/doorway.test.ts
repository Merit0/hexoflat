import { describe, expect, it } from 'vitest';
import { isTerrainPassable } from '../../boards/terrain';
import type { BoardRecipeInput } from '../../content/boards/recipe-schema';
import { DELVE_PROFILES } from '../../content/delves';
import { DELVE_LEVEL_KINDS, delveLevelBoard } from '../../delves/delve-levels';
import type { IHexCoordinates } from '../../map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors, parseCoordinateKey } from '../../utils/hex-utils';
import { runBoardPipeline, type PipelineBoard } from './run-board-pipeline';

const SEEDS = 200;
const LEVELS = DELVE_PROFILES.flatMap((profile) =>
  DELVE_LEVEL_KINDS.map((kind) => ({ id: profile.id, kind, ...delveLevelBoard(profile, kind) })),
);
const keysOf = (cells: readonly IHexCoordinates[]) => new Set(cells.map(coordinateKey));
const around = (key: string) => getHexNeighbors(parseCoordinateKey(key)).map(coordinateKey);

function build(recipe: BoardRecipeInput, seed: string): PipelineBoard {
  return runBoardPipeline(recipe, { boardId: recipe.id, mapId: 'cave', seed });
}

function boardsOf({ id, kind, recipe }: (typeof LEVELS)[number]) {
  return Array.from({ length: SEEDS }, (_, n) => {
    const seed = `${id}-${kind}-${n}`;
    return { seed, built: build(recipe, seed) };
  });
}

function floorOf({ map }: PipelineBoard): Set<string> {
  return keysOf(
    map.cells
      .filter(({ cellType }) => isTerrainPassable(cellType))
      .map(({ coordinates }) => coordinates),
  );
}

function reachedFrom(start: string, open: ReadonlySet<string>): Set<string> {
  const reached = new Set([start]);
  for (const key of reached) for (const near of around(key)) if (open.has(near)) reached.add(near);
  return reached;
}

function withoutDoorway(recipe: BoardRecipeInput): BoardRecipeInput {
  const { stages } = recipe;
  return { ...recipe, stages: { ...stages, bounds: [{ kind: 'wall', enclose: true }], gates: [] } };
}

describe('GATES:doorway opens the outer wall of the entry room', () => {
  it.each(LEVELS)(
    `REQ-DB-009 REQ-DB-011 $id $kind: ${SEEDS} seeds touch only the entry room and the outside`,
    (level) => {
      for (const { seed, built } of boardsOf(level)) {
        const doorway = coordinateKey(built.doorway!);
        const entry = keysOf(built.regions.find(({ role }) => role === 'entry')!.cells);
        const cells = keysOf(built.map.cells.map(({ coordinates }) => coordinates));
        const floor = floorOf(built);
        const inside = around(doorway).filter((key) => floor.has(key));

        expect(inside.length, seed).toBeGreaterThan(0);
        expect(
          inside.every((key) => entry.has(key)),
          seed,
        ).toBe(true);
        expect(
          around(doorway).some((key) => !cells.has(key)),
          seed,
        ).toBe(true);
        expect(keysOf(built.border).has(doorway), seed).toBe(false);

        floor.delete(doorway);
        expect(reachedFrom(inside[0], floor).size, seed).toBe(floor.size);
      }
    },
  );

  it.each(LEVELS)(
    'REQ-DB-004 REQ-DB-005 REQ-DB-012 $id $kind: the border is all mountain and the floor is as before',
    (level) => {
      for (const { seed, built } of boardsOf(level)) {
        const before = build(withoutDoorway(level.recipe), seed);
        const oldBorder = keysOf(before.border);
        const oldFloor = [...floorOf(before)].filter((key) => !oldBorder.has(key));
        const walls = built.map.cells.filter(({ cellType }) => cellType === 'mountain');
        const doorway = coordinateKey(built.doorway!);

        expect(keysOf(walls.map(({ coordinates }) => coordinates)), seed).toEqual(
          keysOf(built.border),
        );
        expect(new Set([...keysOf(built.border), doorway]), seed).toEqual(oldBorder);
        expect(floorOf(built), seed).toEqual(new Set([...oldFloor, doorway]));
      }
    },
  );

  it('REQ-DB-008 the same seed gives the same doorway and the same border', () => {
    for (const { recipe } of LEVELS) {
      const [first, second] = [build(recipe, 'twice'), build(recipe, 'twice')];
      expect(second.doorway).toEqual(first.doorway);
      expect(second.border).toEqual(first.border);
    }
  });

  it('REQ-DB-009 a board without the named room is rejected', () => {
    const { recipe } = LEVELS[0];
    const stages = { ...recipe.stages, gates: [{ kind: 'doorway', role: 'attic' }] };
    expect(() => build({ ...recipe, stages }, 'attic')).toThrow('no room "attic"');
  });
});

it('BOUNDS:wall keeps a border of floor when the recipe names no terrain', () => {
  const { recipe } = LEVELS[0];
  const built = build(withoutDoorway(recipe), 'plain');
  expect(built.border.length).toBeGreaterThan(0);
  expect(built.doorway).toBeUndefined();
  expect(built.map.cells.every(({ cellType }) => cellType === 'ground')).toBe(true);
});
