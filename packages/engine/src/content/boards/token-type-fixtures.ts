import { EHexCollision, EHexobjectGroup } from '../../abstraction/hexobject-abstraction';
import { EDimension } from '../../dimensions/dimensions';
import { EHexActionType } from '../../enums/hex-action-type';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import { formatBoardRow, parseBoardRows } from '../../boards/board-rows';
import type { TContentCatalogue } from '../content-map';
import type { TContentEntry } from '../content-schema';
import type * as Catalogue from './board-catalogue';
import { staticRecipe } from './recipes/static-recipe';
import type { StaticBoardDrawing } from './schemas';
import { CAMPING_BOARD } from './static/camping';
import { FIXTURE_BOARD, FIXTURE_DRAWING, FIXTURE_GATE_AT } from './transition-fixtures';

export const FIXTURE_TOKEN_KEY = 'test-heaven-gate';
export const FIXTURE_TOKEN_LETTER = 'Y';
export const FIXTURE_TOKEN_SPRITE = '/hex-assets/items/base/_placeholder.png';
export const FIXTURE_TOKEN_TITLE = 'content.testHeavenGate.title';

export const FIXTURE_TOKEN_ENTRY: TContentEntry = {
  hexobjectKey: FIXTURE_TOKEN_KEY,
  dimension: EDimension.EARTH,
  tags: ['portal'],
  groupType: EHexobjectGroup.CONSTRUCTION,
  isInteractable: true,
  title: FIXTURE_TOKEN_TITLE,
  subtitle: 'content.testHeavenGate.subtitle',
  description: 'content.testHeavenGate.description',
  collision: EHexCollision.SOLID,
  spritePath: FIXTURE_TOKEN_SPRITE,
  construction: { integrity: 1000, isLocked: false },
  actions: {
    [EHexActionType.ENTER]: { label: 'Enter', durationMs: 400, requiredTool: 'hand', willCost: 0 },
  },
  enter: {
    type: 'WORLD',
    transition: {
      from: ['camp'],
      to: { source: 'BOARD', board: FIXTURE_BOARD },
      arrival: 'RETURN_GATE',
      crossesDimension: true,
    },
  },
};

export const FIXTURE_TOKEN_MESSAGES = {
  en: {
    content: {
      testHeavenGate: {
        title: 'Heaven Gate',
        subtitle: 'Test token type',
        description: 'A gate to the test board in Heaven.',
      },
    },
  },
  uk: {
    content: {
      testHeavenGate: {
        title: 'Небесна брама',
        subtitle: 'Тестовий тип токена',
        description: 'Брама на тестову дошку в Небесах.',
      },
    },
  },
};

export function contentWithFixtureToken(
  content: TContentCatalogue,
  entry: TContentEntry = FIXTURE_TOKEN_ENTRY,
): TContentCatalogue {
  return { ...content, [FIXTURE_TOKEN_KEY]: entry } as TContentCatalogue;
}

export function campWithFixtureToken(): StaticBoardDrawing {
  const grid = parseBoardRows(CAMPING_BOARD.rows);
  grid[FIXTURE_GATE_AT.rowIndex][FIXTURE_GATE_AT.columnIndex] = FIXTURE_TOKEN_LETTER;
  return {
    ...CAMPING_BOARD,
    legend: {
      ...CAMPING_BOARD.legend,
      [FIXTURE_TOKEN_LETTER]: { hexobjectKey: FIXTURE_TOKEN_KEY },
    },
    rows: grid.map(formatBoardRow),
  };
}

export function withTokenTypeFixture(
  rows: typeof Catalogue.BOARD_CATALOGUE,
  { surfaceBoard }: typeof Catalogue,
) {
  const camp = campWithFixtureToken();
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
