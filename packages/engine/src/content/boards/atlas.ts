import { z } from 'zod';
import { exitSideCandidates } from '../../board-creator/drawn-exits';
import { OPPOSITE_SIDE, type ExitSide } from '../../boards/exits';
import { parseBoardRows } from '../../boards/board-rows';
import {
  BoardCatalogueError,
  type BoardCatalogueErrorCode,
} from '../../boards/board-catalogue-error';
import { LOCATION_KEYS, locationRow, type LocationKey } from '../../registry/location-key';
import type { AtlasPosition } from './board-catalogue';
import type { StaticBoardDrawing } from './schemas';
import { STATIC_DRAWINGS } from './index';

export type { AtlasPosition };

export const AtlasPositionSchema = z.object({ x: z.number().int(), y: z.number().int() });

export const BoardAtlasSchema = z
  .partialRecord(z.enum(LOCATION_KEYS), AtlasPositionSchema)
  .superRefine((atlas, ctx) => {
    const seen = new Map<string, string>();
    for (const [boardId, position] of Object.entries(atlas)) {
      if (!position) continue;
      const cell = `${position.x}:${position.y}`;
      const other = seen.get(cell);
      if (other) {
        ctx.addIssue({
          code: 'custom',
          message: `atlas boards "${other}" and "${boardId}" share position ${cell}`,
          path: [boardId],
        });
      }
      seen.set(cell, boardId);
    }
  });
export type BoardAtlas = z.infer<typeof BoardAtlasSchema>;

export const BOARD_ATLAS: BoardAtlas = BoardAtlasSchema.parse(
  Object.fromEntries(
    LOCATION_KEYS.flatMap((key) => {
      const { atlas } = locationRow(key);
      return atlas ? [[key, atlas]] : [];
    }),
  ),
);

const SIDE_OFFSET: Record<ExitSide, AtlasPosition> = {
  N: { x: 0, y: -1 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
  E: { x: 1, y: 0 },
};

function atlasEntries(atlas: BoardAtlas): [LocationKey, AtlasPosition][] {
  return Object.entries(atlas).filter((entry): entry is [LocationKey, AtlasPosition] => !!entry[1]);
}

export function atlasNeighbour(
  boardId: string,
  side: ExitSide,
  atlas: BoardAtlas = BOARD_ATLAS,
): LocationKey | null {
  const here = atlasEntries(atlas).find(([id]) => id === boardId)?.[1];
  if (!here) return null;
  const target = { x: here.x + SIDE_OFFSET[side].x, y: here.y + SIDE_OFFSET[side].y };
  const found = atlasEntries(atlas).find(
    ([, position]) => position.x === target.x && position.y === target.y,
  );
  return found ? found[0] : null;
}

export function expectedExitSides(boardId: string, atlas: BoardAtlas = BOARD_ATLAS): ExitSide[] {
  return (Object.keys(SIDE_OFFSET) as ExitSide[]).filter((side) =>
    atlasNeighbour(boardId, side, atlas),
  );
}

export function arrivalSideFor(exitSide: ExitSide): ExitSide {
  return OPPOSITE_SIDE[exitSide];
}

export interface AtlasExitProblem {
  code: Extract<
    BoardCatalogueErrorCode,
    'ATLAS_EXIT_MISSING' | 'ATLAS_EXIT_UNRESOLVED' | 'ATLAS_EXIT_AMBIGUOUS'
  >;
  message: string;
}

function drawingExitProblems(drawing: StaticBoardDrawing, atlas: BoardAtlas): AtlasExitProblem[] {
  const expected = expectedExitSides(drawing.id, atlas);
  const problems: AtlasExitProblem[] = [];
  const found = new Set<ExitSide>();
  for (const [cell, sides] of exitSideCandidates(parseBoardRows(drawing.rows))) {
    if (sides.length > 1) {
      problems.push({
        code: 'ATLAS_EXIT_AMBIGUOUS',
        message: `drawing "${drawing.id}": '>' at ${cell} is as near to ${sides.join(' and ')}`,
      });
    } else if (!expected.includes(sides[0])) {
      problems.push({
        code: 'ATLAS_EXIT_UNRESOLVED',
        message: `drawing "${drawing.id}": '>' exit on ${sides[0]} has no atlas neighbour`,
      });
    } else {
      found.add(sides[0]);
    }
  }
  for (const side of expected.filter((side) => !found.has(side))) {
    problems.push({
      code: 'ATLAS_EXIT_MISSING',
      message: `drawing "${drawing.id}": atlas has a neighbour on ${side} but no '>' exit there`,
    });
  }
  return problems;
}

export function atlasExitProblems(
  drawings: readonly StaticBoardDrawing[],
  atlas: BoardAtlas = BOARD_ATLAS,
): AtlasExitProblem[] {
  return drawings.flatMap((drawing) => drawingExitProblems(drawing, atlas));
}

export function assertAtlasExits(
  drawings: readonly StaticBoardDrawing[],
  atlas: BoardAtlas = BOARD_ATLAS,
): void {
  const problems = atlasExitProblems(drawings, atlas);
  if (problems.length === 0) return;
  throw new BoardCatalogueError(
    problems[0].code,
    problems.map(({ code, message }) => `[${code}] ${message}`).join('\n'),
  );
}

assertAtlasExits(STATIC_DRAWINGS);
