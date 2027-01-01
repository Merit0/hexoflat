import { vi } from 'vitest';
import { formatBoardRow, parseBoardRows } from '../boards/board-rows';
import { runBoardPipeline } from '../board-setup/pipeline/run-board-pipeline';
import { staticRecipe } from '../content/boards/recipes/static-recipe';
import type { LegendEntry, StaticBoardDrawing } from '../content/boards/schemas';
import { MapRegistry } from '../registry/world-map-registry';
import { parseCoordinateKey } from '../utils/hex-utils';
import { FREE } from './drawn-token-test-setup';
import { redrawn } from './redrawn-location-test-setup';

const realGet = MapRegistry.get.bind(MapRegistry);

export function redraw(
  edits: Record<string, string>,
  legend: Record<string, LegendEntry | null> = {},
): void {
  const real = realGet('silesia');
  const grid = parseBoardRows(real.staticDrawing!.rows);
  for (const [cell, symbol] of Object.entries(edits)) {
    const { columnIndex, rowIndex } = parseCoordinateKey(cell);
    grid[rowIndex][columnIndex] = symbol;
  }
  const drawing: StaticBoardDrawing = {
    ...real.staticDrawing!,
    legend: Object.fromEntries(
      Object.entries({ ...real.staticDrawing!.legend, ...legend }).flatMap(([symbol, entry]) =>
        entry ? [[symbol, entry]] : [],
      ),
    ),
    rows: grid.map(formatBoardRow),
  };
  const recipe = staticRecipe(drawing, { fog: real.recipe.fog });
  redrawn.drawing = drawing;
  vi.spyOn(MapRegistry, 'get').mockImplementation((key) =>
    key === 'silesia'
      ? {
          ...real,
          staticDrawing: drawing,
          recipe,
          create: ({ boardId }) => runBoardPipeline(recipe, { boardId, mapId: key, seed: '' }),
        }
      : realGet(key),
  );
}

export function drawnAsBefore(): void {
  redrawn.drawing = null;
  vi.restoreAllMocks();
}

export const drawBoulders = (instances: number, cell = FREE) =>
  redraw({ [cell]: 'S' }, { S: { hexobjectKey: 'boulder', instances } });
