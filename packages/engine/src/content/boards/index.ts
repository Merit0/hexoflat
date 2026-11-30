import { SILESIA_BOARD } from './static/silesia';
import { SILESIA_NORTH_BOARD } from './static/silesia-north';
import { SILESIA_WEST_BOARD } from './static/silesia-west';
import { SILESIA_EAST_BOARD } from './static/silesia-east';
import { SILESIA_SOUTH_BOARD } from './static/silesia-south';
import type { StaticBoardDrawing } from './schemas';

export const STATIC_DRAWINGS: StaticBoardDrawing[] = [
  SILESIA_BOARD,
  SILESIA_NORTH_BOARD,
  SILESIA_WEST_BOARD,
  SILESIA_EAST_BOARD,
  SILESIA_SOUTH_BOARD,
];

export * from './schemas';
