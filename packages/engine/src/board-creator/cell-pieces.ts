import type { CellPiece } from './board-plan';
import { boundsVoid, boundsWall } from './pieces/bounds';
import { formBlobs } from './pieces/blobs';
import { gatesDoorway } from './pieces/doorway';
import { formDrawing, gatesExits, reliefDrawing } from './pieces/drawing';
import { checkShape } from './pieces/shape';

export type CellPieceRegistry = Readonly<Record<string, CellPiece<unknown>>>;

export const CELL_PIECES: Readonly<Record<string, CellPieceRegistry>> = {
  form: { drawing: formDrawing, blobs: formBlobs },
  relief: { drawing: reliefDrawing },
  bounds: { void: boundsVoid, wall: boundsWall },
  gates: { exits: gatesExits, doorway: gatesDoorway },
  checks: { shape: checkShape },
};
