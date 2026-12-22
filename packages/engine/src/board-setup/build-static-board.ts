import type HexMapModel from '../map/models/hex-map-model';
import type { TFogPolicy } from '../map/models/hex-map-model';
import type { StaticBoardDescriptor } from '../boards/board-descriptors';
import { BOARD_COLUMNS, BOARD_ROWS } from '../boards/board-size';
import { assembleHexMapModel } from '../boards/hex-map-assembly';
import { VOID_CELL } from '../board-creator/board-cell-map';
import { createDrawnCells } from '../board-creator/drawn-cells';
import { hashStaticDrawing } from './drawing-hash';
import { assertExitsStandable } from './walled-in-gates';

export interface BoardBlueprint {
  readonly id: string;
  readonly background: string;
  readonly rows: readonly string[];
}

export function buildStaticBoard(
  blueprint: BoardBlueprint,
  fogPolicy?: TFogPolicy,
  boardId: string = blueprint.id,
): { map: HexMapModel; descriptor: StaticBoardDescriptor } {
  const { id, background, rows } = blueprint;
  const cells = createDrawnCells(rows);
  const map = assembleHexMapModel({
    boardId,
    mapId: id,
    boardColumns: BOARD_COLUMNS,
    boardRows: BOARD_ROWS,
    background,
    fogPolicy,
    cellAt: (coordinates) => cells.get(coordinates) ?? VOID_CELL,
  });
  assertExitsStandable(map, id);
  return { map, descriptor: { kind: 'STATIC', id, drawingHash: hashStaticDrawing(blueprint) } };
}
