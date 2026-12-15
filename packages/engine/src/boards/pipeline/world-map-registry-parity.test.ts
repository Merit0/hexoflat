import { describe, expect, it } from 'vitest';
import { MapRegistry } from '../../registry/world-map-registry';
import { buildStaticBoard } from '../build-static-board';
import { CAMPING_BOARD } from '../../content/boards/static/camping';
import { SILESIA_NORTH_BOARD } from '../../content/boards/static/silesia-north';
import { SILESIA_WEST_BOARD } from '../../content/boards/static/silesia-west';
import { SILESIA_EAST_BOARD } from '../../content/boards/static/silesia-east';
import { SILESIA_SOUTH_BOARD } from '../../content/boards/static/silesia-south';
import { SILESIA_BOARD } from '../../content/boards/static/silesia';
import { StaticBoardDrawingSchema } from '../../content/boards/schemas';
import type { LocationKey } from '../../registry/location-key';
import { hashStaticDrawing } from '../drawing-hash';
import { testGame } from '../../world/game-boards-test-setup';

describe('REQ-BOARD-003 MapRegistry static locations built through the pipeline', () => {
  it.each([
    ['camping', CAMPING_BOARD, 'ALL_REVEALED' as const],
    ['silesia', SILESIA_BOARD, 'FOG' as const],
    ['silesia-north', SILESIA_NORTH_BOARD, 'FOG' as const],
    ['silesia-west', SILESIA_WEST_BOARD, 'FOG' as const],
    ['silesia-east', SILESIA_EAST_BOARD, 'FOG' as const],
    ['silesia-south', SILESIA_SOUTH_BOARD, 'FOG' as const],
  ])('REQ-BOARD-003 %s is identical to the direct buildStaticBoard result', (key, drawing, fog) => {
    const created = MapRegistry.get(key as LocationKey).create({
      boardId: 'test',
      seed: 'any',
      game: testGame(),
    });
    const legacy = buildStaticBoard(drawing, fog, testGame());

    expect(created.map.toJSON()).toEqual(legacy.map.toJSON());
    expect(created.map.fogPolicy).toBe(fog);
    expect(created.descriptor).toEqual({
      kind: 'STATIC',
      id: drawing.id,
      drawingHash: hashStaticDrawing(drawing),
    });
  });

  it.each([
    'camping',
    'silesia',
    'silesia-north',
    'silesia-west',
    'silesia-east',
    'silesia-south',
  ] as const)(
    'REQ-BOARD-003 %s is the same board after any number of entries with any seed',
    (key) => {
      const first = MapRegistry.get(key)
        .create({ boardId: 'test', seed: 'entry-0', game: testGame() })
        .map.toJSON();
      for (let entry = 1; entry <= 20; entry += 1) {
        const again = MapRegistry.get(key).create({
          boardId: 'test',
          seed: `entry-${entry}`,
          game: testGame(),
        });
        expect(again.map.toJSON()).toEqual(first);
      }
    },
  );

  it.each([
    CAMPING_BOARD,
    SILESIA_BOARD,
    SILESIA_NORTH_BOARD,
    SILESIA_WEST_BOARD,
    SILESIA_EAST_BOARD,
    SILESIA_SOUTH_BOARD,
  ])(
    'REQ-BOARD-003 drawing $id holds only fixed cells: plain legend entries and no random pieces',
    (drawing) => {
      const recipe = MapRegistry.get(drawing.id as LocationKey).recipe;
      expect(recipe.kind).toBe('static');
      expect(StaticBoardDrawingSchema.strict().safeParse(drawing).success).toBe(true);
      const kinds = Object.values(recipe.stages)
        .flat()
        .map((piece) => piece.kind);
      expect(kinds.filter((kind) => !['drawing', 'exits', 'void'].includes(kind))).toEqual([]);
    },
  );
});
