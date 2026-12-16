import { describe, expect, it } from 'vitest';
import { contentKey } from '../../content-keys';
import { neckWidths, regionFloorSizes } from '../../../boards/pipeline/neck-width-test-setup';
import { runBoardPipeline, type PipelineBoard } from '../../../boards/pipeline/run-board-pipeline';
import {
  DELVE_LEVEL_KINDS,
  delveLevelBoard,
  type DelveLevelKind,
} from '../../../delves/delve-levels';
import { objectDestinationAction } from '../../../map/object-transition';
import { isEnterableTile } from '../../../hero-movement/move-planner';
import { projectTileForClient } from '../../../world/client-projection';
import { HEXOBJECT_KEYS } from '../../../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../../../utils/hex-utils';
import { DELVE_PROFILES } from '../../delves';
import { isSquadKey } from '../../squad-keys';
import { RecipeSchema } from '../recipe-schema';
import { testGame } from '../../../world/game-boards-test-setup';
import { coveredOrTopTokenOn, tokenOn } from '../../../world/token-commands';
import { servedHidden } from '../../../world/served-tile-test-setup';

const SEEDS = 500;
const LEVEL_KINDS = DELVE_LEVEL_KINDS.map((kind) => [kind] as const);
const WAY_ON: Record<DelveLevelKind, string> = {
  entry: HEXOBJECT_KEYS.DELVE_DESCENT,
  cave: HEXOBJECT_KEYS.DELVE_DESCENT,
  boss: HEXOBJECT_KEYS.DELVE_EXIT_PORTAL,
};

function eachBoard(kind: DelveLevelKind, check: (built: PipelineBoard, seed: string) => void) {
  for (let n = 0; n < SEEDS; n += 1) {
    const { recipe, params } = delveLevelBoard(DELVE_PROFILES[n % DELVE_PROFILES.length], kind);
    const seed = `${kind}-level-${n}`;
    check(runBoardPipeline(recipe, { boardId: recipe.id, seed, params, game: testGame() }), seed);
  }
}

const keysOf = ({ map }: PipelineBoard) =>
  map.tiles.flatMap((tile) => {
    const object = coveredOrTopTokenOn(map, tile);
    return object ? [object.hexobjectKey] : [];
  });

function tileOf({ map }: PipelineBoard, key: string) {
  return map.tiles.find((tile) => coveredOrTopTokenOn(map, tile)?.hexobjectKey === key)!;
}

function cellsOf({ regions }: PipelineBoard, role: string): Set<string> {
  return new Set(
    regions
      .filter((region) => region.role === role)
      .flatMap(({ cells }) => cells.map(coordinateKey)),
  );
}

describe.each(LEVEL_KINDS)('the %s level board', (kind) => {
  it(`REQ-BOARD-001 is a valid recipe that fits the frame, with a fallback seed that builds`, () => {
    const { recipe, params } = delveLevelBoard(DELVE_PROFILES[0], kind);
    expect(() => RecipeSchema.parse(recipe)).not.toThrow();
    const built = runBoardPipeline(recipe, {
      boardId: recipe.id,
      seed: recipe.fallbackSeed!,
      params,
      game: testGame(),
    });
    expect(built.map.tiles.length).toBeGreaterThan(0);
  });

  it.skip(`REQ-BOARD-002 REQ-BOARD-005 ${SEEDS} seeds: one floor, void corners, rooms of 19+ hexes, necks of 1-2`, () => {
    eachBoard(kind, (built, seed) => {
      for (const size of regionFloorSizes(built)) expect(size, seed).toBeGreaterThanOrEqual(19);
      for (const { width } of neckWidths(built)) {
        expect(width, seed).toBeGreaterThanOrEqual(1);
        expect(width, seed).toBeLessThanOrEqual(2);
      }
      const keys = new Set(built.map.tiles.map(({ coordinates }) => coordinateKey(coordinates)));
      const { width, height } = built.map;
      for (const columnIndex of [0, width - 1])
        for (const rowIndex of [0, height - 1])
          expect(keys.has(coordinateKey({ columnIndex, rowIndex })), seed).toBe(false);
    });
  });

  it.skip(`REQ-BOARD-004 REQ-BOARD-006 ${SEEDS} seeds: every object is reachable and every rule is done or explained`, () => {
    eachBoard(kind, (built, seed) => {
      expect(Object.values(built.measures!.stepsToObject), seed).not.toContain(null);
      expect(built.measures!.stepsToObject, seed).toHaveProperty(WAY_ON[kind]);
      expect(
        built.trace.shortfalls.filter(({ required }) => required),
        seed,
      ).toEqual([]);
      for (const { outcome, ruleId } of built.trace.ruleOutcomes)
        if (outcome === 'short')
          expect(built.trace.shortfalls.map((item) => item.ruleId)).toContain(ruleId);
    });
  });

  it('REQ-BOARD-007 the same recipe, seed and parameters give the same board', () => {
    const { recipe, params } = delveLevelBoard(DELVE_PROFILES[1], kind);
    for (let n = 0; n < 50; n += 1) {
      const [first, second] = [0, 1].map(() =>
        runBoardPipeline(recipe, {
          boardId: recipe.id,
          seed: `same-${n}`,
          params,
          game: testGame(),
        }),
      );
      expect(second.map.toJSON()).toEqual(first.map.toJSON());
    }
  });

  it.skip(`GATES:descent ${SEEDS} seeds: one way on, in the border, with floor of a deep room only beside it`, () => {
    eachBoard(kind, (built, seed) => {
      expect(
        keysOf(built).filter((key) => key === WAY_ON[kind]),
        seed,
      ).toHaveLength(1);
      const { coordinates } = tileOf(built, WAY_ON[kind]);
      const deep = cellsOf(built, 'deep');
      const near = getHexNeighbors(coordinates).map((hex) =>
        built.map.tiles.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(hex)),
      );
      expect(near, seed).toContain(undefined);
      const floor = near.filter(
        (tile) => tile && tokenOn(built.map, tile)?.hexobjectKey !== HEXOBJECT_KEYS.STONE_WALL,
      );
      expect(floor.length, seed).toBeGreaterThan(0);
      for (const tile of floor) expect(deep.has(coordinateKey(tile!.coordinates)), seed).toBe(true);
    });
  });
});

describe('what stands on each level', () => {
  it.skip(`the entry level has 2-3 rooms, no squad and no chest (${SEEDS} seeds)`, () => {
    const rooms = new Set<number>();
    eachBoard('entry', (built, seed) => {
      rooms.add(built.regions.length);
      const keys = keysOf(built);
      expect(keys.filter(isSquadKey), seed).toEqual([]);
      expect(keys, seed).not.toContain(HEXOBJECT_KEYS.CHEST);
      expect(new Set(keys), seed).toEqual(
        new Set([
          HEXOBJECT_KEYS.STONE_WALL,
          HEXOBJECT_KEYS.CAVE_EXIT,
          HEXOBJECT_KEYS.DELVE_DESCENT,
        ]),
      );
    });
    expect([...rooms].sort()).toEqual([2, 3]);
  });

  it.skip('entry-level descent stays hidden behind an impassable wall until an effect reveals it', () => {
    eachBoard('entry', (built, seed) => {
      const tile = tileOf(built, HEXOBJECT_KEYS.DELVE_DESCENT);
      tile.isRevealed = true;
      expect(tokenOn(built.map, tile)?.hexobjectKey, seed).toBe(HEXOBJECT_KEYS.STONE_WALL);
      expect(tokenOn(built.map, tile, 'COVERED')?.hexobjectKey, seed).toBe(
        HEXOBJECT_KEYS.DELVE_DESCENT,
      );
      expect(isEnterableTile(built.map, tile.coordinates), seed).toBe(false);
      const saved = built.map.toJSON().tiles.find((tile) => servedHidden(tile))!;
      expect(projectTileForClient(saved, 'UNFOGGED'), seed).not.toHaveProperty('hiddenObject');
      expect(JSON.stringify(built.map.config), seed).not.toContain(HEXOBJECT_KEYS.DELVE_DESCENT);
    });
  });

  it.skip(`the boss squad of the profile stands in a deep room of the boss level only (${SEEDS} seeds)`, () => {
    const { squad } = DELVE_PROFILES[0].boss;
    eachBoard('boss', (built, seed) => {
      expect(
        keysOf(built).filter((key) => key === squad),
        seed,
      ).toHaveLength(1);
      const { coordinates } = tileOf(built, squad);
      expect(cellsOf(built, 'deep').has(coordinateKey(coordinates)), seed).toBe(true);
    });
    eachBoard('cave', (built, seed) => {
      expect(keysOf(built), seed).not.toContain(squad);
    });
  });

  it.skip('the boss squad comes from the profile, not from the recipe', () => {
    const profile = { ...DELVE_PROFILES[0], boss: { squad: contentKey('archer-watch') } };
    const { recipe, params } = delveLevelBoard(profile, 'boss');
    const keys = keysOf(
      runBoardPipeline(recipe, {
        boardId: recipe.id,
        seed: 'other-boss',
        params,
        game: testGame(),
      }),
    );
    expect(keys).toContain('archer-watch');
    expect(keys).not.toContain('bone-court');
  });

  it.skip('the exit portal is inactive until D8: it offers no action', () => {
    const { recipe, params } = delveLevelBoard(DELVE_PROFILES[0], 'boss');
    const board = runBoardPipeline(recipe, {
      boardId: recipe.id,
      seed: 'portal',
      params,
      game: testGame(),
    });
    const hexobject = tokenOn(board.map, tileOf(board, HEXOBJECT_KEYS.DELVE_EXIT_PORTAL));
    expect(hexobject).toMatchObject({ isInteractable: false });
    expect(objectDestinationAction(hexobject, 'WORLD')).toBeNull();
  });
});
