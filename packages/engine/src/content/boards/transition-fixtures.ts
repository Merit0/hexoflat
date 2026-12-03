import { EDimension } from '../../dimensions/dimensions';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import { formatBoardRow, parseBoardRows } from '../../boards/board-rows';
import type * as Catalogue from './board-catalogue';
import { staticRecipe } from './recipes/static-recipe';
import type { StaticBoardDrawing } from './schemas';
import { CAMPING_BOARD } from './static/camping';

export const FIXTURE_BOARD = 'fixture-heaven';
export const FIXTURE_GATE_LETTER = 'Z';
export const FIXTURE_GATE_AT = { columnIndex: 10, rowIndex: 11 };
export const FIXTURE_ARRIVAL = { columnIndex: 4, rowIndex: 6 };

const OPEN_ROW = Array.from({ length: 18 }, () => '.');

export const FIXTURE_DRAWING: StaticBoardDrawing = {
  id: FIXTURE_BOARD,
  dimension: EDimension.HEAVEN,
  background: '/hex-assets/board-hexes/grass-hex.png',
  arrival: FIXTURE_ARRIVAL,
  legend: {},
  rows: Array.from({ length: 17 }, (_, rowIndex) => formatBoardRow(OPEN_ROW, rowIndex)),
};

export function campWithFixtureGate(
  overrides: Record<string, unknown> = {
    transitionBoard: FIXTURE_BOARD,
    transitionCrossesDimension: true,
  },
): StaticBoardDrawing {
  const grid = parseBoardRows(CAMPING_BOARD.rows);
  grid[FIXTURE_GATE_AT.rowIndex][FIXTURE_GATE_AT.columnIndex] = FIXTURE_GATE_LETTER;
  return {
    ...CAMPING_BOARD,
    legend: {
      ...CAMPING_BOARD.legend,
      [FIXTURE_GATE_LETTER]: { hexobjectKey: HEXOBJECT_KEYS.HOMELAND_GATE, overrides },
    },
    rows: grid.map(formatBoardRow),
  };
}

export function withTransitionFixture(
  rows: typeof Catalogue.BOARD_CATALOGUE,
  { surfaceBoard }: typeof Catalogue,
) {
  const camp = campWithFixtureGate();
  return {
    ...rows,
    camping: {
      ...rows.camping,
      drawing: camp,
      recipe: staticRecipe(camp, { fog: 'NONE', entryObject: HEXOBJECT_KEYS.HOMELAND_GATE }),
    },
    [FIXTURE_BOARD]: surfaceBoard('Fixture Heaven', FIXTURE_DRAWING, { x: 9, y: 9 }),
  };
}
