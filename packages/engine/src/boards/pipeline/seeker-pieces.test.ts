import { describe, expect, it } from 'vitest';
import { EDimension } from '../../dimensions/dimensions';
import type { BoardRecipeInput } from '../../content/boards/recipe-schema';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import { axialToOffset, coordinateKey, getHexNeighbors, hexDistance } from '../../utils/hex-utils';
import { gatesSeekerCamp } from './pieces/seeker-field';
import { draftFrom, pieceContext } from './piece-test-setup';
import { runBoardPipeline } from './run-board-pipeline';
import { testGame } from '../../world/game-boards-test-setup';
import { tokenOn } from '../../world/token-commands';

const SEEDS = 200;
const CENTER = { q: 5, r: 6 };
const RADIUS = 4;
const centre = axialToOffset(CENTER);

function seekerBoard(seed: string, stages: Partial<BoardRecipeInput['stages']> = {}) {
  return runBoardPipeline(
    {
      id: 'seeker-probe',
      dimension: EDimension.EARTH,
      version: 1,
      kind: 'generated',
      layout: 'extended',
      frame: { columns: 24, rows: 18 },
      background: '',
      fog: 'SIGHT',
      stages: {
        form: [{ kind: 'seeker-field', center: CENTER, radius: RADIUS, edgeGapChance: 0.35 }],
        ...stages,
      },
    },
    { boardId: 'test', seed, game: testGame() },
  );
}

const BORDER = [
  { kind: 'seeker-border', center: CENTER, radius: RADIUS + 1, pattern: ['tree', 'rock', 'rock'] },
];
const regionOf = (built: ReturnType<typeof seekerBoard>, id: string) =>
  built.regions.find((region) => region.id === id)!.cells;

describe('FORM:seeker-field', () => {
  it('FORM:seeker-field keeps the whole inside, breaks only the edge and starts the hero on it', () => {
    const sizes = new Set<number>();
    for (let i = 0; i < SEEDS; i += 1) {
      const built = seekerBoard(`field-${i}`);
      const floor = regionOf(built, 'field');
      const [start] = regionOf(built, 'start');
      sizes.add(floor.length);
      expect(floor.filter((hex) => hexDistance(centre, hex) < RADIUS)).toHaveLength(37);
      expect(floor.every((hex) => hexDistance(centre, hex) <= RADIUS)).toBe(true);
      expect(hexDistance(centre, start)).toBe(RADIUS);
      expect(floor.map(coordinateKey)).toContain(coordinateKey(start));
    }
    expect(sizes.size).toBeGreaterThan(3);
  });

  it('FORM:seeker-field depends only on the seed it was asked for', () => {
    expect(seekerBoard('same').map.toJSON()).toEqual(seekerBoard('same').map.toJSON());
    expect(seekerBoard('same').map.toJSON()).not.toEqual(seekerBoard('other').map.toJSON());
  });
});

describe('BOUNDS:seeker-border', () => {
  it.skip('BOUNDS:seeker-border closes the field with one full ring of trees and rocks', () => {
    for (let i = 0; i < SEEDS; i += 1) {
      const { map } = seekerBoard(`border-${i}`, { bounds: BORDER });
      const border = map.tiles.filter((tile) => tile.regionId === 'border');
      expect(border).toHaveLength(6 * (RADIUS + 1));
      const kinds = border.map((tile) => tokenOn(map, tile)!.hexobjectKey);
      expect(kinds.filter((key) => key === HEXOBJECT_KEYS.TREE)).toHaveLength(10);
      expect(kinds.filter((key) => key === HEXOBJECT_KEYS.ROCK)).toHaveLength(20);
      expect(border.every((tile) => hexDistance(centre, tile.coordinates) === RADIUS + 1)).toBe(
        true,
      );
    }
  });
});

describe('GATES:seeker-camp', () => {
  it.skip('GATES:seeker-camp replaces exactly one border object beside the hero start with the camping door', () => {
    for (let i = 0; i < SEEDS; i += 1) {
      const built = seekerBoard(`camp-${i}`, {
        bounds: BORDER,
        gates: [{ kind: 'seeker-camp', hexobject: 'camping-entrance' }],
      });
      const doors = built.map.tiles.filter(
        (tile) => tokenOn(built.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.CAMPING_ENTRANCE,
      );
      expect(doors).toHaveLength(1);
      expect(doors[0].regionId).toBe('border');
      expect(regionOf(built, 'exit')).toEqual([doors[0].coordinates]);
      const aroundStart = getHexNeighbors(regionOf(built, 'start')[0]).map(coordinateKey);
      expect(aroundStart).toContain(coordinateKey(doors[0].coordinates));
      expect(built.map.tiles.filter((tile) => tile.regionId === 'border')).toHaveLength(30);
    }
  });

  it('GATES:seeker-camp refuses a board with no hero start or no border beside it', () => {
    const draft = draftFrom(['F F', 'F F']);
    const run = () =>
      gatesSeekerCamp.run(
        draft,
        { kind: 'seeker-camp', hexobject: HEXOBJECT_KEYS.CAMPING_ENTRANCE },
        pieceContext('camp'),
      );
    expect(run).toThrow(/hero start/);
    const cells = [{ columnIndex: 0, rowIndex: 0 }];
    draft.regions.push({ id: 'start', role: 'hero-start', cells });
    expect(run).toThrow(/border/);
  });
});
