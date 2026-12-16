import { describe, expect, it } from 'vitest';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import { contentKey } from '../../content/content-keys';
import type { HexTileModel } from '../../map/models/hex-tile-model';
import { coordinateKey, getHexNeighbors } from '../../utils/hex-utils';
import { checkTacticalBudget, ringOf } from './pieces/battlefield';
import { draftFrom, pieceContext, probeRecipe } from './piece-test-setup';
import { runBoardPipeline } from './run-board-pipeline';
import { testGame } from '../../world/game-boards-test-setup';
import { tokenIdOn, tokenOn } from '../../world/token-commands';

const SEEDS = 200;
const FRAME = { frame: { columns: 13, rows: 11 } };
const FULL_HEXAGON = { kind: 'hexagon', radius: 4 };

type Piece = { kind: string; [key: string]: unknown };

function field(seed: string, stages: { form?: Piece[]; relief?: Piece[]; objects?: Piece[] }) {
  return runBoardPipeline(probeRecipe({ form: [FULL_HEXAGON], ...stages }), {
    boardId: 'test',
    seed,
    game: testGame(),
  });
}

const keysOf = (tiles: HexTileModel[]) => new Set(tiles.map((t) => coordinateKey(t.coordinates)));

function sharesEdge(tile: HexTileModel, keys: Set<string>): boolean {
  return getHexNeighbors(tile.coordinates).some((hex) => keys.has(coordinateKey(hex)));
}

describe('FORM:hexagon', () => {
  it('FORM:hexagon lays every hex within the radius and nothing else', () => {
    const { map, regions } = field('full', {});
    expect(map.tiles).toHaveLength(61);
    expect(regions).toHaveLength(1);
    expect(regions[0]).toMatchObject({ id: 'field', role: 'field' });
    expect(map.tiles.every((tile) => ringOf(FRAME, tile.coordinates) <= 4)).toBe(true);
    expect(map.tiles.every((tile) => tile.regionId === 'field')).toBe(true);
  });

  it('FORM:hexagon edgeNoise takes hexes off the outer ring only, within its range', () => {
    const removedCounts = new Set<number>();
    for (let i = 0; i < SEEDS; i += 1) {
      const form = [{ ...FULL_HEXAGON, edgeNoise: [2, 4] }];
      const { map } = field(`noise-${i}`, { form });
      removedCounts.add(61 - map.tiles.length);
      const inner = map.tiles.filter((tile) => ringOf(FRAME, tile.coordinates) < 4);
      expect(inner).toHaveLength(37);
    }
    expect([...removedCounts].sort()).toEqual([2, 3, 4]);
  });
});

describe('RELIEF:battle-features', () => {
  const relief = [
    {
      kind: 'battle-features',
      hazards: [2, 2],
      hazard: 'saw',
      ledges: [3, 3],
      rubble: [2, 4],
      oil: [1, 1],
    },
  ];

  it.skip('RELIEF:battle-features sets the asked counts inside the outer ring, oil beside a saw and ledges in one run', () => {
    for (let i = 0; i < SEEDS; i += 1) {
      const seed = `features-${i}`;
      const fieldMap = field(seed, { relief }).map;
      const { tiles } = fieldMap;
      const of = (terrain: string) => tiles.filter((tile) => tile.terrain === terrain);
      const sawTiles = tiles.filter((tile) => tokenOn(fieldMap, tile)?.hexobjectKey === 'saw');
      expect(sawTiles, seed).toHaveLength(2);
      for (const tile of sawTiles) {
        expect(tile.terrain, seed).toBe('ground');
        expect(ringOf(FRAME, tile.coordinates), seed).toBeLessThanOrEqual(3);
      }
      expect(of('ledge'), seed).toHaveLength(3);
      expect(of('oil').length, seed).toBeLessThanOrEqual(1);
      expect(of('rubble').length, seed).toBeGreaterThanOrEqual(2);
      expect(of('rubble').length, seed).toBeLessThanOrEqual(4);
      for (const tile of tiles) {
        if (tile.terrain === 'ground' || tile.terrain === 'oil') continue;
        expect(ringOf(FRAME, tile.coordinates), seed).toBeLessThanOrEqual(3);
      }
      const saws = keysOf(sawTiles);
      for (const oil of of('oil')) expect(sharesEdge(oil, saws), seed).toBe(true);
      const ledges = keysOf(of('ledge'));
      for (const ledge of of('ledge')) expect(sharesEdge(ledge, ledges), seed).toBe(true);
    }
  });

  it('RELIEF:battle-features with empty ranges changes nothing', () => {
    const none = [
      {
        kind: 'battle-features',
        hazards: [0, 0],
        hazard: 'saw',
        ledges: [0, 0],
        rubble: [0, 0],
        oil: [0, 0],
      },
    ];
    const fieldMap = field('none', { relief: none }).map;
    const { tiles } = fieldMap;
    expect(tiles.every((tile) => tile.terrain === 'ground')).toBe(true);
    expect(tiles.every((tile) => tokenIdOn(fieldMap, tile) === null)).toBe(true);
  });
});

describe('OBJECTS:battle-cover', () => {
  it.skip('OBJECTS:battle-cover stands 2-4 pillars or boulders on plain inner floor, never two side by side', () => {
    const kinds = new Set<string>();
    for (let i = 0; i < SEEDS; i += 1) {
      const seed = `cover-${i}`;
      const fieldMap = field(seed, {
        relief: [
          {
            kind: 'battle-features',
            hazards: [2, 2],
            hazard: 'saw',
            ledges: [2, 2],
            rubble: [0, 0],
            oil: [0, 0],
          },
        ],
        objects: [{ kind: 'battle-cover', cover: [2, 4], objects: ['stone-wall', 'rock'] }],
      }).map;
      const { tiles } = fieldMap;
      const cover = tiles.filter((tile) => {
        const object = tokenOn(fieldMap, tile);
        return object && object.hexobjectKey !== 'saw';
      });
      expect(cover.length, seed).toBeGreaterThanOrEqual(2);
      expect(cover.length, seed).toBeLessThanOrEqual(4);
      const coverKeys = keysOf(cover);
      for (const tile of cover) {
        kinds.add(tokenOn(fieldMap, tile)!.hexobjectKey);
        expect(tile.terrain, seed).toBe('ground');
        expect(ringOf(FRAME, tile.coordinates), seed).toBeLessThanOrEqual(3);
        expect(sharesEdge(tile, coverKeys), seed).toBe(false);
      }
    }
    expect([...kinds].sort()).toEqual([HEXOBJECT_KEYS.ROCK, HEXOBJECT_KEYS.STONE_WALL].sort());
  });
});

describe('CHECKS:tactical-budget', () => {
  const BUDGET = {
    kind: 'tactical-budget' as const,
    hazards: [1, 2] as [number, number],
    minLedges: 1,
    cover: [1, 2] as [number, number],
    minCombos: 1,
    blocking: [HEXOBJECT_KEYS.STONE_WALL, HEXOBJECT_KEYS.ROCK],
    hazard: contentKey('saw'),
  };
  const judge = (rows: string[], params = BUDGET) =>
    checkTacticalBudget.run(draftFrom(rows), params, pieceContext('budget'));

  it('CHECKS:tactical-budget accepts a field inside every limit', () => {
    expect(judge(['F S L F', 'F F F F', 'F B F F'])).toEqual({ ok: true });
  });

  it.each([
    ['no saw', ['F F L F', 'F F F F', 'F B F F'], 'HAZARDS_OUT_OF_RANGE', 'hazards 0'],
    ['three saws', ['S S L S', 'F F F F', 'F B F F'], 'HAZARDS_OUT_OF_RANGE', 'hazards 3'],
    ['no ledge', ['F S F F', 'F F F F', 'F B F F'], 'TOO_FEW_LEDGES', 'ledges 0'],
    ['no cover', ['F S L F', 'F F F F', 'F F F F'], 'COVER_OUT_OF_RANGE', 'cover 0'],
    [
      'a saw with nothing beside it',
      ['S F F L', 'F F F F', 'F B F F'],
      'TOO_FEW_PUSH_COMBOS',
      'no push combo',
    ],
    [
      'a field cut in two',
      ['F S L F', 'B B B B', 'F F F F'],
      'DISCONNECTED_FLOOR',
      'field is split',
    ],
  ])('CHECKS:tactical-budget refuses %s', (_name, rows, code, reason) => {
    const params =
      reason === 'field is split' ? { ...BUDGET, cover: [1, 4] as [number, number] } : BUDGET;
    expect(judge(rows, params)).toEqual({ ok: false, code, reason });
  });

  it('CHECKS:tactical-budget counts only cells of the field, not the border wall', () => {
    expect(judge(['# S L #', 'F F F F', 'F B F F'].map((row) => row.replace('#', 'F')))).toEqual({
      ok: true,
    });
    expect(judge(['F S L F', 'F F F F', 'F F F F', '# # # #'])).toEqual({
      ok: false,
      code: 'COVER_OUT_OF_RANGE',
      reason: 'cover 0',
    });
  });
});
