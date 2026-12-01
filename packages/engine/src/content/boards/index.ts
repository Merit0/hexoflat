import { BOARD_CATALOGUE, type BoardCatalogueRow } from './board-catalogue';
import { assertDrawingLegends } from './drawing-legend';
import type { StaticBoardDrawing } from './schemas';

const ROWS: readonly BoardCatalogueRow[] = Object.values(BOARD_CATALOGUE);

export const STATIC_DRAWINGS: StaticBoardDrawing[] = ROWS.flatMap((row) =>
  row.location && row.drawing ? [row.drawing] : [],
);

assertDrawingLegends(STATIC_DRAWINGS);

export * from './schemas';
