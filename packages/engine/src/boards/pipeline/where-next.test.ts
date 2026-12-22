import { EDimension } from '../../dimensions/dimensions';
import { describe, expect, it } from 'vitest';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import type { BoardRecipeInput } from '../../content/boards/recipe-schema';
import type { StaticBoardDrawing } from '../../content/boards/schemas';
import { getHexNeighbors, hexDistance } from '../../utils/hex-utils';
import { BOARD_COLUMNS, BOARD_ROWS } from '../board-size';
import { runBoardPipeline } from './run-board-pipeline';
import { testGame } from '../../world/game-boards-test-setup';
import { tokenOn } from '../../world/token-commands';

type Piece = { kind: string; [key: string]: unknown };

const SHORE_ROWS = 2;

function fieldRows(waterRows: number): string[] {
  return Array.from({ length: BOARD_ROWS }, (_, row) => {
    const symbol = row >= BOARD_ROWS - waterRows ? '=' : '.';
    const cells = Array.from({ length: BOARD_COLUMNS }, () => symbol);
    return (row % 2 === 1 ? ' ' : '') + cells.join(' ');
  });
}

function fieldWith(waterRows: number, objects: Piece[]): BoardRecipeInput {
  const drawing: StaticBoardDrawing = {
    id: 'shore-probe',
    dimension: EDimension.EARTH,
    background: '',
    legend: {},
    rows: fieldRows(waterRows),
  };
  return {
    id: 'shore-probe',
    dimension: EDimension.EARTH,
    version: 1,
    kind: 'generated',
    frame: { columns: BOARD_COLUMNS, rows: BOARD_ROWS },
    background: '',
    fog: 'SIGHT',
    stages: {
      form: [{ kind: 'drawing', drawing }],
      relief: [{ kind: 'drawing' }],
      objects,
    },
  };
}

describe('WHERE:next', () => {
  it.skip('WHERE:next puts objects only on tiles touching the named terrain', () => {
    const rules = [
      {
        kind: 'rules',
        rules: [
          {
            id: 'shore-rocks',
            pick: HEXOBJECT_KEYS.ROCK,
            count: 5,
            where: { next: 'water' },
          },
        ],
      },
    ];
    for (let i = 0; i < 50; i += 1) {
      const built = runBoardPipeline(fieldWith(SHORE_ROWS, rules), {
        boardId: 'test',
        seed: `next-${i}`,
        game: testGame(),
      });
      const rocks = built.map.cells.filter(
        (tile) => tokenOn(built.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.ROCK,
      );
      expect(rocks).toHaveLength(5);
      for (const rock of rocks) {
        const touchesWater = getHexNeighbors(rock.coordinates).some((neighbor) =>
          built.map.cells.some(
            (tile) => tile.terrain === 'water' && hexDistance(tile.coordinates, neighbor) === 0,
          ),
        );
        expect(touchesWater).toBe(true);
      }
    }
  });

  it('WHERE:next reports a shortfall when the terrain is absent', () => {
    const built = runBoardPipeline(
      fieldWith(0, [
        {
          kind: 'rules',
          rules: [{ id: 'dry', pick: HEXOBJECT_KEYS.ROCK, count: 2, where: { next: 'water' } }],
        },
      ]),
      { boardId: 'test', seed: 'dry', game: testGame() },
    );
    expect(built.trace.shortfalls[0]?.ruleId).toBe('dry');
    expect(built.trace.shortfalls[0]?.placed).toBe(0);
  });
});
