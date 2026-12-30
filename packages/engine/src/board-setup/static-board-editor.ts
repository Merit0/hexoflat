import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { contentKey } from '../content/content-keys';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import type { LegendEntry, StaticBoardDrawing } from '../content/boards/schemas';
import { parseBoardRows, formatBoardRow } from '../boards/board-rows';
import {
  GROUND_SYMBOL,
  MOUNTAIN_SYMBOL,
  VOID_SYMBOL,
  WALL_SYMBOL,
  WATER_SYMBOL,
} from '../boards/board-symbols';
import { terrainFromSymbol } from '../boards/terrain';
import { coordinateKey } from '../utils/hex-utils';

const LETTER_ALPHABET = [
  ...Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)),
  ...Array.from({ length: 10 }, (_, i) => String(i)),
];

function legendEntriesEqual(a: LegendEntry, b: LegendEntry): boolean {
  if (a.hexobjectKey !== b.hexobjectKey || a.replacement !== b.replacement) return false;
  if ((a.instances ?? 1) !== (b.instances ?? 1)) return false;
  return JSON.stringify(a.overrides ?? {}) === JSON.stringify(b.overrides ?? {});
}

export function findOrAllocateLegendLetter(
  legend: StaticBoardDrawing['legend'],
  entry: LegendEntry,
  elsewhere: ReadonlyMap<string, string> = new Map(),
): string {
  for (const [letter, existing] of Object.entries(legend)) {
    if (terrainFromSymbol(letter) === null && legendEntriesEqual(existing, entry)) return letter;
  }

  const used = new Set(Object.keys(legend));
  const shared = [...elsewhere].find(
    ([letter, hexobjectKey]) => hexobjectKey === entry.hexobjectKey && !used.has(letter),
  );
  if (shared) return shared[0];
  const free = LETTER_ALPHABET.find((letter) => !used.has(letter) && !elsewhere.has(letter));
  if (!free) throw new Error('static board editor: no free legend letter or digit left');
  return free;
}

function withCell(
  drawing: StaticBoardDrawing,
  coord: IHexCoordinates,
  symbol: string,
): StaticBoardDrawing {
  const grid = parseBoardRows(drawing.rows);
  const row = grid[coord.rowIndex];
  if (!row || coord.columnIndex < 0 || coord.columnIndex >= row.length) {
    throw new Error(
      `static board editor: (${coord.columnIndex},${coord.rowIndex}) is outside the drawing`,
    );
  }

  const nextRow = [...row];
  nextRow[coord.columnIndex] = symbol;
  const rows = grid.map((cells, rowIndex) =>
    rowIndex === coord.rowIndex
      ? formatBoardRow(nextRow, rowIndex)
      : formatBoardRow(cells, rowIndex),
  );

  return { ...drawing, rows };
}

export function placeGroundAt(
  drawing: StaticBoardDrawing,
  coord: IHexCoordinates,
): StaticBoardDrawing {
  return withCell(drawing, coord, GROUND_SYMBOL);
}

export function placeWallAt(
  drawing: StaticBoardDrawing,
  coord: IHexCoordinates,
): StaticBoardDrawing {
  return withCell(drawing, coord, WALL_SYMBOL);
}

export function placeVoidAt(
  drawing: StaticBoardDrawing,
  coord: IHexCoordinates,
): StaticBoardDrawing {
  return withCell(drawing, coord, VOID_SYMBOL);
}

export function placeHexobjectAt(
  drawing: StaticBoardDrawing,
  coord: IHexCoordinates,
  hexobjectKey: THexobjectKey,
  elsewhere: ReadonlyMap<string, string> = new Map(),
): StaticBoardDrawing {
  const entry: LegendEntry = { hexobjectKey };
  const letter = findOrAllocateLegendLetter(drawing.legend, entry, elsewhere);
  const legend = { ...drawing.legend, [letter]: entry };
  return withCell({ ...drawing, legend }, coord, letter);
}

export function placeMountainAt(
  drawing: StaticBoardDrawing,
  coord: IHexCoordinates,
): StaticBoardDrawing {
  return withCell(drawing, coord, MOUNTAIN_SYMBOL);
}

export function placeWaterAt(
  drawing: StaticBoardDrawing,
  coord: IHexCoordinates,
): StaticBoardDrawing {
  return withCell(drawing, coord, WATER_SYMBOL);
}

export interface BoardObjectSummary {
  hexobjectKey: THexobjectKey;
  count: number;
  cellKeys: string[];
}

export function listBoardObjects(drawing: StaticBoardDrawing): BoardObjectSummary[] {
  const byKey = new Map<THexobjectKey, BoardObjectSummary>();

  parseBoardRows(drawing.rows).forEach((cells, rowIndex) => {
    cells.forEach((symbol, columnIndex) => {
      const entry = drawing.legend[symbol];
      if (!entry) return;
      const hexobjectKey = contentKey(entry.hexobjectKey);
      const summary = byKey.get(hexobjectKey) ?? {
        hexobjectKey,
        count: 0,
        cellKeys: [],
      };
      summary.count += entry.instances ?? 1;
      summary.cellKeys.push(coordinateKey({ columnIndex, rowIndex }));
      byKey.set(hexobjectKey, summary);
    });
  });

  return [...byKey.values()].sort((a, b) => a.hexobjectKey.localeCompare(b.hexobjectKey));
}

export function removeAllOfKind(
  drawing: StaticBoardDrawing,
  hexobjectKey: THexobjectKey,
): StaticBoardDrawing {
  const doomed = new Set(
    Object.entries(drawing.legend)
      .filter(([, entry]) => entry.hexobjectKey === hexobjectKey)
      .map(([letter]) => letter),
  );
  const rows = parseBoardRows(drawing.rows).map((cells, rowIndex) =>
    formatBoardRow(
      cells.map((symbol) =>
        doomed.has(symbol) && terrainFromSymbol(symbol) === null ? GROUND_SYMBOL : symbol,
      ),
      rowIndex,
    ),
  );
  const legend = Object.fromEntries(
    Object.entries(drawing.legend).filter(([letter]) => !doomed.has(letter)),
  );
  return { ...drawing, legend, rows };
}
