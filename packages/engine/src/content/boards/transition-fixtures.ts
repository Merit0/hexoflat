import { EHexCollision, EHexobjectGroup } from '../../abstraction/hexobject-abstraction';
import { EDimension } from '../../dimensions/dimensions';
import { EHexActionType } from '../../enums/hex-action-type';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import { formatBoardRow, parseBoardRows } from '../../boards/board-rows';
import type { TContentCatalogue } from '../content-map';
import type { TContentEntry } from '../content-schema';
import type { TransitionOverrides } from '../transition-contract';
import type * as Catalogue from './board-catalogue';
import { staticRecipe } from './recipes/static-recipe';
import type { StaticBoardDrawing } from './schemas';
import { CAMPING_BOARD } from './static/camping';

export const FIXTURE_BOARD = 'fixture-heaven';
export const FIXTURE_GATE_BACK_KEY = 'test-gate-back';
export const FIXTURE_GATE_LETTER = 'Z';
export const FIXTURE_GATE_AT = { columnIndex: 10, rowIndex: 11 };
const GATE_BACK_LETTER = 'X';
export const FIXTURE_ARRIVAL = { columnIndex: 4, rowIndex: 6 };

const OPEN_ROW = Array.from({ length: 18 }, () => '.');
const GATE_ROW = OPEN_ROW.with(FIXTURE_GATE_AT.columnIndex, GATE_BACK_LETTER);

const FIXTURE_GATE_BACK: TContentEntry = {
  hexobjectKey: FIXTURE_GATE_BACK_KEY,
  dimension: EDimension.HEAVEN,
  tags: ['portal'],
  groupType: EHexobjectGroup.CONSTRUCTION,
  isInteractable: true,
  title: 'content.testGateBack.title',
  subtitle: 'content.testGateBack.subtitle',
  description: 'content.testGateBack.description',
  collision: EHexCollision.SOLID,
  spritePath: '/hex-assets/items/base/_placeholder.png',
  construction: { integrity: 1000, isLocked: false },
  actions: { [EHexActionType.ENTER]: { label: 'Enter', willCost: 0 } },
  enter: {
    type: 'WORLD',
    transition: {
      from: ['surface'],
      to: { source: 'BOARD', board: 'camping' },
      arrival: 'RETURN_GATE',
      crossesDimension: true,
    },
  },
};

export function contentWithGateBack(content: TContentCatalogue): TContentCatalogue {
  return { ...content, [FIXTURE_GATE_BACK_KEY]: FIXTURE_GATE_BACK } as TContentCatalogue;
}

export const FIXTURE_DRAWING: StaticBoardDrawing = {
  id: FIXTURE_BOARD,
  dimension: EDimension.HEAVEN,
  background: '/hex-assets/board-hexes/grass-hex.png',
  arrival: FIXTURE_ARRIVAL,
  legend: {
    [GATE_BACK_LETTER]: { hexobjectKey: FIXTURE_GATE_BACK_KEY },
  },
  rows: Array.from({ length: 17 }, (_, rowIndex) =>
    formatBoardRow(rowIndex === FIXTURE_GATE_AT.rowIndex ? GATE_ROW : OPEN_ROW, rowIndex),
  ),
};

export function campWithFixtureGate(
  overrides: TransitionOverrides = {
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
      recipe: staticRecipe(camp),
    },
    [FIXTURE_BOARD]: surfaceBoard('Fixture Heaven', FIXTURE_DRAWING, { x: 9, y: 9 }),
  };
}
